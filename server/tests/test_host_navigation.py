import asyncio

import pytest
from pydantic import ValidationError

from app.agent.tools.base import ToolExecutionContext
from app.agent.tools.host_navigation import HostNavigationArguments, build_host_navigation_tool


def test_host_navigation_requires_authenticated_target_and_never_returns_url():
    async def resolve(target, context):
        return (
            target.type == "project"
            and target.id == "known"
            and context.tenant_id == "org"
            and context.owner_membership_id == "owner"
        )

    tool = build_host_navigation_tool(resolve)
    owner = ToolExecutionContext(tenant_id="org", owner_membership_id="owner")
    assert asyncio.run(tool.handler({"type": "project", "id": "known"}, owner)) == {
        "ok": True,
        "host_navigation": {"type": "project", "id": "known"},
    }
    assert not asyncio.run(tool.handler({"type": "project", "id": "unknown"}, owner))["ok"]
    assert not (
        asyncio.run(tool.handler({"type": "project", "id": "known"}, ToolExecutionContext()))
    )["ok"]
    with pytest.raises(ValidationError):
        HostNavigationArguments.model_validate(
            {"type": "project", "id": "known", "url": "https://example.com"}
        )


def test_verified_host_source_and_navigation_are_persisted_by_the_normal_runtime(settings):
    from fastapi.testclient import TestClient

    from app.agent.model import ModelStreamEvent
    from app.agent.prompt import AgentSourceContextRegistry
    from app.main import create_app
    from tests.test_lifecycle import post, wait_run
    from tests.test_runtime import FakeAgentEventStream

    class Model:
        async def stream(self, messages):
            if messages[-1]["role"] == "tool":
                yield ModelStreamEvent(kind="content", content="Navigation is available.")
            else:
                yield ModelStreamEvent(
                    kind="tool_calls",
                    tool_calls=[
                        {
                            "id": "open-host",
                            "name": "open_host_resource",
                            "arguments": '{"type":"project","id":"guide"}',
                        },
                    ],
                )

    seen = []

    def source(identity, source_id, version):
        seen.append((str(identity.tenant_id), str(identity.membership_id), source_id, version))
        return {"title": "Website refresh"}

    def navigate(target, context):
        return (
            (context.tenant_id, context.owner_membership_id) == seen[0][:2]
            and (target.type, target.id) == ("project", "guide")
        )

    registry = AgentSourceContextRegistry()
    registry.register("project", source)
    app = create_app(
        settings,
        model_client=Model(),
        event_stream=FakeAgentEventStream(),
        source_context_registry=registry,
        host_navigation_resolver=navigate,
    )
    with TestClient(app) as client:
        reply = post(
            client,
            "/sessions",
            {
                "content": "Open guide",
                "context": {
                    "source_type": "project",
                    "source_id": "website",
                    "source_version": "1",
                },
            },
        )
        assert reply.status_code == 200, reply.text
        detail = wait_run(client, reply.json()["session"]["id"])
        assert detail["context"]["source_id"] == "website"
        assert detail["context"]["source_version"] == "1"
        assert seen[0][2:] == ("website", "1")
        part = next(p for p in detail["messages"][-1]["content_parts"] if p["kind"] == "tool_call")
        result = part["metadata"]["result"]
        assert result == {"ok": True, "host_navigation": {"type": "project", "id": "guide"}}
        assert "operation_outcome" not in part["metadata"]
