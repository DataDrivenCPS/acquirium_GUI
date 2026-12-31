"""Keeps the answers of slow questions for a while: what happened in a year takes Acquirium seconds to work out, and the
pages ask it again whenever they are opened."""
import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Hashable
from concurrent.futures import Future
from typing import Any

class Cache:
    """Answers by question. One that is asked while it is still being worked out waits for that same answer."""

    def __init__(self, size: int = 50):
        self.size = size  # of more answers, the ones asked for longest ago go
        self._answers: OrderedDict[Hashable, tuple[float, Future]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, question: Hashable, work_out: Callable[[], Any], seconds: float) -> Any:
        """The answer to the question, worked out unless there is one that is at most so many seconds old."""
        with self._lock:
            asked, answer = self._answers.get(question, (0.0, None))
            mine = answer is None or time.monotonic() - asked > seconds
            if mine:
                answer = Future()
                self._answers[question] = (time.monotonic(), answer)
            self._answers.move_to_end(question)
            while len(self._answers) > self.size:
                self._answers.popitem(last=False)
        if mine:
            try:
                answer.set_result(work_out())
            except BaseException as error:
                with self._lock:  # an error is not an answer to keep: the next one to ask tries again
                    if self._answers.get(question, (0.0, None))[1] is answer:
                        del self._answers[question]
                answer.set_exception(error)
        return answer.result()

    def clear(self) -> None:
        with self._lock:
            self._answers.clear()
