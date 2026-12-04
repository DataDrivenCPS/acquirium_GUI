# Acquirium GUI

A web graphical interface for building [Acquirium](https://github.com/DataDrivenCPS/acquirium) queries:
* A query builder window that supports adding entities, filtering on entity and measurement conditions, relating other entities through predicates, and outputting entity measurements vs. metadata
* A query builder graph that visualizes each query step created in the query builder window
* A query results window that displays query metadata and time-series measurements, with aggregation and export options
* A query Python window that allows a user experienced with the language to reproduce queries in their own environment

See the [Wiki](https://github.com/DataDrivenCPS/acquirium_GUI/wiki) for more user documentation. Refer to the `backend` and `frontend` folders for maintainer documentation.

## Prerequisites

- [Python >=3.12](https://www.python.org/downloads/release/python-3120/)
- The Acquirium Python wheel will install all necessary libraries needed, including [Acquirium 0.4.1](https://github.com/DataDrivenCPS/acquirium)
