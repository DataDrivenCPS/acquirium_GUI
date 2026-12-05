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

## The Documentation tab

The three-line button in the top-left corner opens a menu with two tabs: **Acquirium GUI** (the working page) and
**Documentation**. Documentation has two sections:

- **Tutorials** shows the tutorial videos, each with its title and description, ready to play.
- **Reference** links to the wiki, which opens in a new tab.

To add a tutorial video, add an entry to `TUTORIAL_VIDEOS` in
[`frontend/src/components/docs/docsIndex.ts`](frontend/src/components/docs/docsIndex.ts). Its `src` is a YouTube or
Loom link (shown in that site's player), or the path of a video file of your own: put the file in
`frontend/public/videos/` and write `src: '/videos/your-file.mp4'`. Video files are large and stay in git's history
for good, so prefer a hosted link for long videos. To change the wiki link, change `WIKI_URL` in the same file.
