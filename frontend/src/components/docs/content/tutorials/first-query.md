# Build your first query

A query is a question about your plant, such as "which sensors are on the pumps?". You build it step by step in the **Query builder**, and nothing runs until you press **Run**.

## 1. Add a step

The buttons at the top of the Query builder add steps:

- **Add entity**: start from a kind of equipment, such as a pump.
- **Add related entity**: move on from one piece of equipment to what it connects to.
- **Use measurements**: bring in the sensors (streams) that measure the equipment.
- **Refocus** and **Add filter step**: narrow or redirect a longer query.

Press **Add entity**. A box appears labelled **Step 1: entity**.

## 2. Say what you mean

In the **Class** box, type the kind of equipment you want, for example `pump`. You do not need the exact technical name. If the text could mean several things, the page lists the closest matches after you press Run, and you pick the one you meant.

The **Alias** box gives the step a short name you can refer to in later steps. You can leave it blank.

## 3. Add its measurements

Press **Use measurements**. A second box, **Step 2: measurement**, appears. Leave its fields as they are: it measures the equipment from step 1.

## 4. Run it

Press **Run**, at the top-right of the Query builder. The **Query results** window shows a table with one row for each match. For example, each pump appears with its sensors, shown by their names.

This table is the query's **metadata**: it tells you what matched, but not yet the sensor values. The tutorial **Look at readings and shape them** shows how to see the values.

If **Run** is greyed out, you have no steps yet. If an error appears under the steps, read it: it usually says which text was not understood and lists the closest matches.

## 5. Narrow it down with a filter

On a step, press **Add filter** to keep only the matches you care about. Each step offers only the properties that apply to it: equipment properties on an entity step, sensor properties on a measurement step. On **Step 2: measurement**, pick a property, such as `quantity_kind`, and type the value you want, such as `pressure`. Press **Run** again to see the narrower table. Press **Remove filter** to undo it.

## 6. See the query as a graph

The **Graph** window shows what your query matched, as boxes for the equipment and lines for how it connects. It draws after you press **Run**, and redraws when you press **Run** again or remove a step.

## 7. See the query as Python

The **Python** window, beside the builder, shows the same query as a short Python script. It updates as you change the steps. Press **Copy** to paste it into your own scripts. You do not need to read it to use the GUI.

## Changing and removing steps

Edit any box and run again. **Remove step** takes a step away. The steps are kept while you look at results, so you can come back and adjust them.
