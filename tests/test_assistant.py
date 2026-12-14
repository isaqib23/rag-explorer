from backend.assistant import Message, answer
from backend.index import Config, Index
from backend.ingest import read_document


def index(*contents):
    return Index(
        [
            read_document(f"sample{i}.txt", content.encode())
            for i, content in enumerate(contents)
        ],
        Config(model="local-tfidf"),
    )


def test_definition_is_not_coverage(monkeypatch):
    def unexpected(*args, **kwargs):
        raise AssertionError("No benefit was retrieved")

    monkeypatch.setattr("backend.assistant.chat", unexpected)
    idx = index(
        "Dental Care means examinations, cleanings and fillings. Hearing aids are covered.",
        "Eye exams are covered up to 100%.",
    )
    reply = answer(idx, Message(question="is dental is fully covered"))
    assert reply["state"] == "unknown"
    assert "table of benefits" in reply["answer"]
    assert reply["hits"]


def test_promote_terms_and_reject_unsupported_numbers(monkeypatch):
    definitions = ["Dental fully covered? Dental care means procedures on teeth."] * 8
    idx = index(
        *definitions,
        "Dental reimbursement is 80% per year.",
    )

    def respond(system, payload, **kwargs):
        assert "80%" in payload["passages"][1]
        return {
            "points": [
                {"text": "Yes, dental is fully covered.", "source": 1},
                {"text": "Dental reimbursement is 100%.", "source": 1},
                {"text": "Dental reimbursement is 80%.", "source": 22},
                {"text": "Dental reimbursement is 80%.", "source": 1},
            ]
        }

    monkeypatch.setattr("backend.assistant.chat", respond)
    reply = answer(idx, Message(question="Is dental fully covered?"))
    assert reply["answer"] == "Dental reimbursement is 80%. [1]"
    assert reply["hits"][0] == 8


def test_follow_up_and_source_filter(monkeypatch):
    idx = index(
        "Dental care is covered. Annual limit is AED 500.",
        "Dental care is covered up to AED 600.",
    )

    def respond(system, payload, **kwargs):
        assert "dental" in payload["previous_questions"][0]
        assert "600" not in str(payload)
        return {"points": [{"text": "The annual limit is AED 500.", "source": 1}]}

    monkeypatch.setattr("backend.assistant.chat", respond)
    reply = answer(
        idx,
        Message(
            question="What is the annual limit?",
            previous=["Is dental covered?"],
            source="sample0.txt",
        ),
    )
    assert reply["hits"] == [0]
    assert reply["state"] == "answered"
    assert "dental" in reply["rewritten"]


def test_offline_and_missing_results(monkeypatch):
    def unavailable(*args, **kwargs):
        raise ValueError("No model")

    monkeypatch.setattr("backend.assistant.chat", unavailable)
    idx = index("The library opens at ten.")
    assert (
        answer(idx, Message(question="When does the library open?"))["state"]
        == "unavailable"
    )
    assert answer(idx, Message(question="Sailing?"))["state"] == "unknown"


def test_do_not_transfer_full_coverage_between_services(monkeypatch):
    idx = index("Dental care is covered at 80%. Vision is fully covered at 100%.")

    def wrong_subject(*args, **kwargs):
        return {
            "points": [{"text": "Yes, dental is fully covered at 100%.", "source": 1}]
        }

    monkeypatch.setattr("backend.assistant.chat", wrong_subject)
    reply = answer(idx, Message(question="Is dental fully covered?"))
    assert reply["state"] == "unknown"


def test_benefits_can_be_a_general_question(monkeypatch):
    idx = index("The benefits of RAG include citing the source.")

    def respond(*args, **kwargs):
        return {"points": [{"text": "RAG can cite the source.", "source": 1}]}

    monkeypatch.setattr("backend.assistant.chat", respond)
    reply = answer(idx, Message(question="What are the benefits of RAG?"))
    assert reply["state"] == "answered"
