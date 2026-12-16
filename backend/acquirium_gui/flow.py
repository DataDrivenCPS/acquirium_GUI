"""The plant as the water flows through it: which unit feeds which, how far along each unit is, and the treatment
process a place comes after. Read from the plant model's topology; no readings are fetched."""
from collections import deque
from typing import Any, Iterable

# Everything water flows through: the equipment and the junctions between (the S223 class both belong to)
CONNECTABLE = "http://data.ashrae.org/standard223#Connectable"
# Aliases in the flow queries: a unit, a unit it feeds directly, and any unit when asking for its processes
FEEDER = "feeder"
FED = "fed"
NODE = "node"

class Flow:
    """The plant's flow graph. `depth` says how far along the plant each unit is, as the number of units between it
    and the inlet; `processes` holds the treatment processes of the units that have any."""

    def __init__(self, links: Iterable[tuple[str, str]], processes: dict[str, list[str]]):
        self.processes = processes
        self._feeders: dict[str, set[str]] = {}  # the units feeding each unit
        self._fed: dict[str, set[str]] = {}  # the units each unit feeds
        for feeder, fed in links:
            self._fed.setdefault(feeder, set()).add(fed)
            self._feeders.setdefault(fed, set()).add(feeder)
        self.depth = self._depths()

    def _depths(self) -> dict[str, int]:
        """Each unit's distance from an inlet (a unit that nothing feeds), counted in units along the shortest way.
        A plant has side inlets too (a dosing tank, an air line), so the distances come from the main inlet: the
        one that reaches the most units and, between equals, the farthest. Another inlet only places the units no
        earlier one reached. A recycle or backwash line leads back to a unit already placed, and changes nothing."""
        inlets = sorted(unit for unit in self._fed if unit not in self._feeders)
        # sorted() keeps equal inlets in name order, so every poll gives the same answer
        reaches = sorted((self._distances(inlet) for inlet in inlets),
                         key=lambda reach: (len(reach), max(reach.values())), reverse=True)
        depth: dict[str, int] = {}
        for reach in reaches:
            for unit, distance in reach.items():
                depth.setdefault(unit, distance)
        return depth

    def _distances(self, inlet: str) -> dict[str, int]:
        """How many units each unit downstream of `inlet` is away from it (a breadth-first walk)."""
        distance = {inlet: 0}
        queue = deque([inlet])
        while queue:
            unit = queue.popleft()
            for fed in self._fed.get(unit, ()):
                if fed not in distance:
                    distance[fed] = distance[unit] + 1
                    queue.append(fed)
        return distance

    def stage(self, units: Iterable[str]) -> list[str]:
        """The treatment processes a place comes after: those of the given units, else those of the nearest units
        upstream that have any, however far (all of them when several are equally near). [] when nothing upstream
        has a process."""
        level = set(units)
        seen = set(level)
        while level:
            found = {process for unit in level for process in self.processes.get(unit, ())}
            if found:
                return sorted(found)
            level = {feeder for unit in level for feeder in self._feeders.get(unit, ())} - seen
            seen |= level
        return []

def read_flow(acq: Any) -> Flow:
    """The flow graph of the plant Acquirium knows; empty when its model has no topology. Two graph queries."""
    # direction="downstream" with max_depth=1 walks from each unit to the units it feeds directly
    links = (acq.query().entity(CONNECTABLE, alias=FEEDER)
             .related(CONNECTABLE, frm=FEEDER, direction="downstream", max_depth=1, alias=FED).metadata())
    nodes = acq.query().entity(CONNECTABLE, alias=NODE).include("process").metadata()
    processes: dict[str, list[str]] = {}
    for row in nodes.to_dicts():  # a unit with two processes has two rows
        if row.get(f"{NODE}.process") is not None:
            processes.setdefault(row[NODE], []).append(row[f"{NODE}.process"])
    return Flow(((row[FEEDER], row[FED]) for row in links.to_dicts()), processes)
