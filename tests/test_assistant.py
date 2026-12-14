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
        if isinstance(payload, list):
            return {"supported": [True]}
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
        if isinstance(payload, list):
            return {"supported": [True]}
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


def test_check_withholds_contradicted_claim(monkeypatch):
    def respond(system, payload, **kw):
        if isinstance(payload, list):
            assert len(payload) == 2
            return {"supported": [False, True]}
        return {
            "points": [
                {"text": "The bank opens on Monday.", "source": 1},
                {"text": "The bank opens on Friday.", "source": 1},
            ]
        }

    monkeypatch.setattr("backend.assistant.chat", respond)
    reply = answer(
        index("The bank opens on Friday."), Message(question="When does the bank open?")
    )
    assert "Monday" not in reply["answer"]
    assert "Monday" in reply["flagged"][0]["text"]
    assert reply["points"][0]["supported"] is True


def test_sheet_uses_column_names_and_preserves_empty_cells():
    import io

    import openpyxl

    book = openpyxl.Workbook()
    book.active.append(["Benefit", "Annual limit", "Copay"])
    book.active.append(["Dental", None, "20%"])
    book.active.append(["Vision", "800", "10%"])
    blob = io.BytesIO()
    book.save(blob)
    rows = read_document("plans.xlsx", blob.getvalue()).sections
    assert rows[1][1] == "Benefit: Dental | Copay: 20%"
    assert "Annual limit: 800" in rows[2][1]


def test_explicit_coverage_column_is_distinct_from_copay(monkeypatch):
    monkeypatch.setattr(
        "backend.assistant.chat", lambda *args, **kwargs: {"points": []}
    )
    question = Message(question="Is dental fully covered?")
    reply = answer(index("Service: Dental | Coverage: 80% | Copay: 20%"), question)
    assert reply["answer"] == "No. The table lists 80% coverage. [1]"
    assert answer(index("Service: Dental | Copay: 20%"), question)["state"] == "unknown"
