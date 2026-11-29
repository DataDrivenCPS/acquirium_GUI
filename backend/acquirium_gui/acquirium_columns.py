"""Where this app's column names and Acquirium's differ."""
import polars as pl

def with_point_id(readings: pl.DataFrame) -> pl.DataFrame:
    """A narrow readings table from Acquirium with its stream identifier column named point_id.

    Acquirium 0.4.1 calls that column property_id; the app, its API and its page call it point_id, so the name
    is converted here, where the table comes in. A table without property_id is returned as it is (an empty
    table from Acquirium has other identifier columns)."""
    if "property_id" not in readings.columns:
        return readings
    return readings.rename({"property_id": "point_id"})
