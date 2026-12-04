# Look at readings and shape them

A query first shows its **metadata**, which is what matched. To see the values those sensors recorded, switch to the readings view. This tutorial assumes you have a query with a **Use measurements** step, as in **Build your first query**.

## 1. View the readings

After you Run the query, press **View readings** in the Query results window. The button is greyed out when the query has no measurements step, because only measurements have readings.

The table now shows each stream's newest readings. Every stream says which equipment it belongs to, so you can tell which pump a reading came from. The equipment's name is on top of its streams, and each stream's name is under it, with its unit in brackets when it has one. Times are in UTC, while the Streams window shows your local time.

## 2. The Data aggregation panel

Below the table, the **Data aggregation** panel shapes the readings. Change the choices, then press **Apply** to run the query again with them. Nothing changes until you press Apply.

| Control | What it does |
| --- | --- |
| Readings per stream | How many readings to show for each stream. Blank means 100. |
| Order | *Newest first* keeps the latest readings. *Oldest first* keeps the earliest. |
| Layout | *Wide* is one column per stream. *Narrow* is one row per reading. |
| Group by | Combines readings into one row per stream. Available once Layout is *Narrow*. |
| Summarize with | Appears once you group: count, mean, min, max, sum, first or last. |

## 3. Wide or narrow

- **Wide** is best for looking at several sensors side by side: one row for each moment in time, one column for each stream.
- **Narrow** is best for scanning one long list: one row for each reading, with the stream's name, the time and the value.

## 4. Summarize the readings

Say you want the average pressure of each pump's sensor:

1. Set **Layout** to **Narrow**.
2. Set **Group by** to **Stream**.
3. Set **Summarize with** to **mean**.
4. Press **Apply**.

You get one row for each stream with its average. Two pumps that both have a stream called "intake flow rate" get a row each. They are never averaged together.

Good to know:

- **Readings per stream** limits what is pulled before summarizing. A mean with a limit of 10 is the mean of 10 readings, not of the stream's whole history.
- **First** and **last** mean the earliest and latest reading in time, whichever order you chose.
- You can only group by stream, because every stream has its own unit and averaging different units would mean nothing.

## 5. Go back

Press **Back to metadata** to return to the matched streams. Changing a step in the Query builder while readings are showing clears them, so old values are never mistaken for the new query's.
