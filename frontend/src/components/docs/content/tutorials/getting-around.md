# Getting around the GUI

This tutorial shows you the parts of the page, so you know where to look for what. It takes about five minutes and needs nothing but the page open in your browser.

## The menu and the two tabs

The three-line button in the top-left corner shows and hides the menu on the left. The menu has two tabs:

- **Acquirium GUI** is the working page: your plant's streams, the query tools and the drivers.
- **Documentation** is this guide.

Switching tabs does not lose your work. A query you were building is still there when you come back.

## The windows

The Acquirium GUI tab is a grid of windows. Click a window's title to fold it up to its title bar, and click again to open it.

- **Streams** lists every stream Acquirium records. A stream is one sensor's readings over time. Each row shows the newest reading with its unit, quantity kind and source. The list refreshes every few seconds, and the **Filter streams** box narrows it.
- **Graph** draws the equipment your query matched, with lines showing how it connects. It stays empty until you press **Run** in the Query builder, and redraws when you press **Run** again or remove a step. Drag to move around it and scroll to zoom.
- **Query builder** is where you ask questions, step by step, without writing code.
- **Python** shows the question you built as a Python script that you can copy.
- **Query results** shows the answer.
- **Drivers** lists what feeds data into Acquirium and whether each driver is running.

## Sample data

When Acquirium has no streams or drivers yet, the Streams and Drivers windows show made-up example rows, marked **Sample data**. As soon as real data arrives it replaces them.

## The Status and Settings buttons

The **Status** button in the top-right corner has a coloured dot:

- **Green**: everything is working.
- **Amber**: something is still starting or rebuilding. This is normal for the first few seconds after the server starts.
- **Red**: something is down.

Click it to see one row for each part of the system. Press Escape, or click anywhere else, to close it.

The **Settings** button beside it opens one window of settings, grouped in sections that fold up. Every change is saved straight away and applies to your next query.

## Where to go next

Try **Find a stream and look at its readings** for the quickest way to see data, then **Build your first query** to ask your own questions.
