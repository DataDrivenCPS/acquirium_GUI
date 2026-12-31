"""Reads time series from Acquirium: readings, one value per bucket of time, or only the readings where a value changes.

Everything the pages show over time comes through here. Acquirium does the reducing (`reduce` in the body of its
POST /timeseries), so a year of a stream with a reading every ten seconds comes back as 365 daily means and not as
three million rows. One request can ask for many streams, which takes Acquirium far less than a request for each.
"""
import json
from datetime import datetime
from typing import Any
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import pyarrow as pa
import pyarrow.ipc as ipc

# Seconds to wait for Acquirium before a request fails
REQUEST_TIMEOUT_S = 120
TOO_OLD = ("This Acquirium server cannot summarize readings over time, which this page needs. "
           "It takes an Acquirium newer than 0.4.1 (POST /timeseries with `reduce`).")

class AcquiriumError(RuntimeError):
    """Acquirium refused a request or could not answer it; the message is Acquirium's own reason."""

def read_many(address: str, uris: list[str], *, start: str | None = None, end: str | None = None, limit: int | None = None,
              order: str = "asc", value_mode: str = "default", every: str | None = None, aggregate: str = "mean",
              changes_only: bool = False) -> dict[str, list[tuple[datetime, Any]]]:
    """The (time, value) rows of each stream between start (included) and end (not included), by URI. A stream
    without any has an empty list. A stream whose name in the control system changed is read as one.

    With `every` ("300s") a row is the `aggregate` (mean, min, max, count, ...) of the numbers in a bucket of that
    size, at the start of the bucket; a bucket without a number has no row. With `changes_only` the rows are the
    first reading and each one whose value differs from the one before. `limit` and `order` count and sort the rows
    of each stream as they come out, so limit=1 with order="desc" is the newest bucket, change or reading.

    `value_mode` says which readings count: "numeric", "text", "typed" for both, or "default", which leaves out the
    text of a stream that holds numbers. Raises NotImplementedError for an Acquirium that cannot reduce."""
    uris = list(dict.fromkeys(uris))
    if not uris:
        return {}
    body: dict[str, Any] = {"uris": uris, "start": start, "end": end, "limit": limit, "order": order, "value_mode": value_mode}
    if every is not None:
        # Only numbers have a mean. Asked for them, a stream of text answers with nothing and not with an error.
        body |= {"reduce": {"kind": "resample", "every": every, "agg": aggregate, "label": "left"}, "value_mode": "numeric"}
    elif changes_only:
        body["reduce"] = {"kind": "changes"}
    table = _post(address, {name: value for name, value in body.items() if value is not None})
    rows: dict[str, list[tuple[datetime, Any]]] = {uri: [] for uri in uris}
    times = table.column("ts").cast(pa.timestamp("us", tz="UTC"), safe=False).to_pylist()  # Python keeps microseconds
    for uri, time, number, text in zip(table.column("uri").to_pylist(), times, table.column("number").to_pylist(), table.column("text").to_pylist()):
        rows[uri].append((time, text if number is None else number))
    return rows

def read_timeseries(address: str, uri: str, **params: Any) -> list[tuple[datetime, Any]]:
    """The rows of one stream; the parameters are those of read_many."""
    return read_many(address, [uri], **params)[uri]

def _post(address: str, body: dict) -> pa.Table:
    """Acquirium's POST /timeseries. The answer is an Arrow stream, the table format Acquirium sends readings in."""
    request = Request(f"{address}/timeseries", data=json.dumps(body).encode(), method="POST",
                      headers={"Content-Type": "application/json", "Accept": "application/vnd.apache.arrow.stream"})
    try:
        with urlopen(request, timeout=REQUEST_TIMEOUT_S) as response:
            return ipc.open_stream(response).read_all()
    except HTTPError as error:
        if error.code in (404, 405):  # an Acquirium up to 0.4.1 only has the GET route
            raise NotImplementedError(TOO_OLD) from error
        raise AcquiriumError(_reason(error)) from error

def _reason(error: HTTPError) -> str:
    try:
        detail = json.loads(error.read()).get("detail")
    except (ValueError, AttributeError):
        detail = None
    return f"Acquirium could not read the time series: {detail or error}"
