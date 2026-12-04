import time
from datetime import datetime, timezone
import polars as pl
import pytest
from acq_repo import WATERTAP_DATA_DIR, find_acquirium_repo

# A parquet column that the model names a property after is the stream "wbs:" + the column. The model now names 14
# properties differently (with a unit suffix such as "-pa"), so the driver cannot match their columns: it makes a new
# stream labelled with the column name instead, and the model's own stream gets no readings.
POINT_PREFIX = "wbs:"
TIME_COLUMN = "timestamp"
MODEL_STREAMS = 46  # every property the model defines, plus the columns that matched none of them
SOURCE_STREAMS = 32  # one per parquet column

# Reads the WaterTAP parquet file(s) the driver replays, oldest row first
def read_source_rows() -> pl.DataFrame:
    files = sorted((find_acquirium_repo() / WATERTAP_DATA_DIR).glob("*.parquet"))
    return pl.concat([pl.read_parquet(file) for file in files]).sort(TIME_COLUMN)

# The source writes times without a zone; Acquirium reports them as UTC
def as_utc(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)

# Returns the stream a parquet column feeds, or None: the model's stream "wbs:<column>" when there is one, else the
# stream the driver made for the column, which is labelled with the column name
def stream_for_column(streams: dict, column: str):
    if POINT_PREFIX + column in streams:
        return streams[POINT_PREFIX + column]
    return next((s for s in streams.values() if s["label"] == column and not s["point"].startswith(POINT_PREFIX)), None)

# Polls /streams until the stream of every parquet column has a reading at the source's last time, then returns all
# the streams by point. The driver replays the file in the background, so the newest reading is not there right away.
def wait_for_last_readings(api, last_time: datetime, columns: list, timeout=300.0, interval=3.0) -> dict:
    deadline = time.time() + timeout
    streams = {}
    while time.time() < deadline:
        body = api.get("/streams").json()
        streams = {stream["point"]: stream for stream in body["streams"]}
        fed = [stream_for_column(streams, column) for column in columns]
        if body["source"] == "live" and len(streams) == MODEL_STREAMS and all(
                stream and stream["latest_time"] and datetime.fromisoformat(stream["latest_time"]) == last_time
                for stream in fed):
            return streams
        time.sleep(interval)
    pytest.fail(f"streams never all reached {last_time} after {timeout:.0f}s; last response: {streams}")

# The query the Query window would send to list every stream with its metadata
ALL_STREAMS_QUERY = {"steps": [
    {"kind": "measurement", "alias": "point"},
    {"kind": "include", "names": ["label", "unit", "quantity_kind"]},
]}

# The server in this class loads the WaterTAP parquet data, so it needs an
# Acquirium checkout and is skipped without one.
@pytest.mark.usefixtures("watertap_server")
class TestWatertapValuesReachTheApi:

    @pytest.fixture(scope="class")
    @classmethod
    def source(cls):
        return read_source_rows()

    @pytest.fixture(scope="class")
    @classmethod
    def streams(cls, watertap_server, source):
        columns = [name for name in source.columns if name != TIME_COLUMN]
        last_time = as_utc(source[TIME_COLUMN][-1])
        return wait_for_last_readings(watertap_server, last_time, columns)

    # Runs ALL_STREAMS_QUERY through the route and returns its rows as dicts keyed by column name.
    # Depends on `streams` so the driver has finished loading before the query runs.
    @pytest.fixture(scope="class")
    @classmethod
    def query_rows(cls, watertap_server, streams):
        body = watertap_server.post("/query/run", json=ALL_STREAMS_QUERY).json()
        assert body["source"] == "live" and not body["truncated"]
        assert body["total_rows"] == len(body["rows"])
        return [dict(zip(body["columns"], row)) for row in body["rows"]]

    # Asserts every parquet column feeds a stream, no two columns share one, and the model's 14 other streams stay
    # empty (the source has 32 columns and the model 46 streams)
    @pytest.mark.slow
    def test_every_source_column_is_a_stream(self, source, streams):
        columns = [name for name in source.columns if name != TIME_COLUMN]
        fed = [stream_for_column(streams, column) for column in columns]
        assert len(columns) == SOURCE_STREAMS and all(fed)
        assert len({stream["point"] for stream in fed}) == len(columns)
        empty = [stream for stream in streams.values() if stream not in fed]
        assert len(empty) == MODEL_STREAMS - SOURCE_STREAMS
        assert all(stream["latest_value"] is None for stream in empty)

    # Asserts each parquet column's stream has the last value of that column as its newest reading
    @pytest.mark.slow
    def test_latest_value_is_the_last_source_value(self, source, streams):
        last_row = source.row(-1, named=True)
        wrong = {
            column: (stream_for_column(streams, column)["latest_value"], last_row[column])
            for column in last_row if column != TIME_COLUMN
            if stream_for_column(streams, column)["latest_value"] != pytest.approx(last_row[column])
        }
        assert not wrong, f"(api value, source value) differs for: {wrong}"

    # Asserts every stream the model defines carries the label and quantity kind the Streams window shows. The
    # streams the driver made for unmatched columns have only a label, which test_source_columns_match_model_properties
    # covers.
    @pytest.mark.slow
    def test_every_model_stream_has_a_label_and_quantity_kind(self, streams):
        model_streams = {point: stream for point, stream in streams.items() if point.startswith(POINT_PREFIX)}
        assert len(model_streams) == MODEL_STREAMS - 14
        incomplete = [point for point, stream in model_streams.items() if not (stream["label"] and stream["quantity_kind"])]
        assert not incomplete

    # Asserts every stream that matched a model property (the 32 "wbs:" streams) has a unit. The 14 streams the driver
    # made for unmatched parquet columns have none, so not every stream does (see
    # test_source_columns_match_model_properties)
    @pytest.mark.slow
    def test_every_model_stream_has_a_unit(self, streams):
        unitless = [point for point, stream in streams.items() if point.startswith(POINT_PREFIX) and not stream["unit"]]
        assert not unitless

    # Asserts every parquet column lands on a stream the model defines. 14 columns do not, because the model renamed
    # their properties (for example "RO-in-pressure" is now "RO-in-pressure-pa"), so this is a known gap in the
    # parquet files or the model (it passes, and flags XPASS, once they agree).
    @pytest.mark.slow
    @pytest.mark.xfail(strict=True, reason="14 parquet columns use the old property names, so they get streams of their own")
    def test_source_columns_match_model_properties(self, source, streams):
        columns = [name for name in source.columns if name != TIME_COLUMN]
        unmatched = [column for column in columns if POINT_PREFIX + column not in streams]
        assert not unmatched

    # Asserts a query for every measurement property finds every stream /streams lists, once each
    @pytest.mark.slow
    def test_query_finds_every_stream_once(self, streams, query_rows):
        points = [row["point"] for row in query_rows]
        assert sorted(points) == sorted(streams)

    # Asserts the query and /streams agree on each stream's label, unit and quantity kind
    @pytest.mark.slow
    def test_query_metadata_matches_streams(self, streams, query_rows):
        disagree = {}
        for row in query_rows:
            stream = streams[row["point"]]
            for field in ("label", "unit", "quantity_kind"):
                if row[f"point.{field}"] != stream[field]:
                    disagree[(row["point"], field)] = (row[f"point.{field}"], stream[field])
        assert not disagree, f"(query value, /streams value) differs for: {disagree}"
