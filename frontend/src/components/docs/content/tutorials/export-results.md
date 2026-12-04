# Export your results

You can save any table in the Query results window as a file, to open in a spreadsheet or use in another program.

## 1. Get a table

Run a query, or select streams, and press **View readings** if you want values. The export buttons sit above the table and stay greyed out until the table has rows.

## 2. Name the file (optional)

Type a name in the **Enter a file name** box. You do not need to add a file ending: the right one is added for you. Leave the box empty and the file is named after what it holds and today's date, for example `query-readings-2026-11-28`.

## 3. Choose a format

| Button | Saves | Good for |
| --- | --- | --- |
| **CSV** | Comma-separated values | Excel and other spreadsheets |
| **JSON** | A list of records | Programs and scripts |
| **TXT** | Tab-separated text | A quick look, or pasting into a document |

Your browser saves the file where it keeps downloads.

## What is in the file

The file holds the table as it looks on the page, with the same column names. In a wide readings table, a column is named by its equipment and stream together, such as `Pump 1 | Intake In (Flow Rate)`. An empty value is an empty cell in CSV and TXT, and `null` in JSON.

## If the table is long

The page shows at most 1,000 rows (the **Maximum Rows** setting). When a result is longer, it says "Showing the first 1,000 of N rows", and the buttons add **Only the rows shown are exported**. To export everything, raise **Maximum Rows** in **Settings**, or bring the table under the limit with a smaller **Readings per stream** or by grouping the readings.
