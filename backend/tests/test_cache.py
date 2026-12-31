import threading
import pytest
import acquirium_gui.cache as cache
from acquirium_gui.cache import Cache

@pytest.fixture
def clock(monkeypatch):
    """A clock the test sets: clock[0] is the time in seconds."""
    now = [100.0]
    monkeypatch.setattr(cache.time, "monotonic", lambda: now[0])
    return now

# Asserts that an answer is kept for its time and no longer, each question for itself
@pytest.mark.fast
def test_answers_are_kept_for_a_while(clock):
    asked = []
    answers = Cache()
    def ask(question):
        return answers.get(question, lambda: asked.append(question) or f"{question}{len(asked)}", 60)
    assert [ask("a"), ask("a"), ask("b")] == ["a1", "a1", "b2"]
    clock[0] += 61
    assert (ask("a"), asked) == ("a3", ["a", "b", "a"])

# Asserts that an error is passed on and not kept
@pytest.mark.fast
def test_an_error_is_not_an_answer():
    answers = Cache()
    with pytest.raises(ZeroDivisionError):
        answers.get("a", lambda: 1 / 0, 60)
    assert answers.get("a", lambda: "fine", 60) == "fine"

# Asserts that of too many answers the ones asked for longest ago are worked out again
@pytest.mark.fast
def test_only_so_many_are_kept():
    answers = Cache(size=2)
    for question in ("a", "b", "a", "c"):
        answers.get(question, lambda: "old", 60)
    assert [answers.get(question, lambda: "new", 60) for question in ("a", "c")] == ["old", "old"]
    assert answers.get("b", lambda: "new", 60) == "new"

# Asserts that two who ask at once wait for the same answer
@pytest.mark.fast
def test_the_same_question_at_once_is_worked_out_once():
    answers, started, finish, worked = Cache(), threading.Event(), threading.Event(), []
    def slow():
        worked.append(1)
        started.set()
        finish.wait(5)
        return "answer"
    got = []
    first = threading.Thread(target=lambda: got.append(answers.get("a", slow, 60)))
    first.start()
    started.wait(5)
    second = threading.Thread(target=lambda: got.append(answers.get("a", slow, 60)))
    second.start()
    finish.set()
    first.join(5), second.join(5)
    assert (got, len(worked)) == (["answer", "answer"], 1)
