import polars as pl
import pytest
from acquirium_gui.acquirium_columns import with_point_id

# Acquirium 0.4.1 calls the stream identifier column of its narrow readings table property_id; this app calls it point_id

# Asserts that the identifier column is renamed and every other column and row is kept as it was
@pytest.mark.fast
def test_property_id_becomes_point_id():
    frame = pl.DataFrame({"data_alias": ["a"], "property_id": ["ns1:a"], "time": [1], "value_numeric": [2.0], "value_text": [None]})
    result = with_point_id(frame)
    assert result.columns == ["data_alias", "point_id", "time", "value_numeric", "value_text"]
    assert result["point_id"].to_list() == ["ns1:a"]

# Asserts that a table that already has point_id is left alone
@pytest.mark.fast
def test_point_id_is_left_alone():
    frame = pl.DataFrame({"data_alias": ["a"], "point_id": ["ns1:a"]})
    assert with_point_id(frame).equals(frame)

# Asserts that an empty readings table, which Acquirium returns with different identifier columns, passes through
@pytest.mark.fast
def test_empty_table_without_either_column_passes_through():
    frame = pl.DataFrame(schema={"data_alias": pl.String, "property_uri": pl.String, "stream_uri": pl.String})
    assert with_point_id(frame).equals(frame)
