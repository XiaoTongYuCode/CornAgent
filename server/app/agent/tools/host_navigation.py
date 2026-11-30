"""Opt-in navigation: authorize an object reference, never execute a model URL."""

from __future__ import annotations

import inspect
from collections.abc import Awaitable, Callable
from typing import Any

from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from app.agent.tools.base import ToolDefinition, ToolExecutionContext


class HostNavigationArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: str = Field(pattern=r"^[A-Za-z0-9_.:-]{1,100}$")
    id: str = Field(min_length=1, max_length=200, pattern=r"^[^\x00-\x1f\x7f]+$")


HostNavigationResolver = Callable[
    [HostNavigationArguments, ToolExecutionContext],
    bool | Awaitable[bool],
]


def build_host_navigation_tool(resolve: HostNavigationResolver) -> ToolDefinition:
    async def open_resource(
        arguments: dict[str, Any], context: ToolExecutionContext
    ) -> dict[str, Any]:
        target = HostNavigationArguments.model_validate(arguments)
        if not target.id.strip() or not context.tenant_id or not context.owner_membership_id:
            allowed = False
        else:
            result = await run_in_threadpool(resolve, target, context)
            allowed = await result if inspect.isawaitable(result) else result
        if allowed is not True:
            return {
                "ok": False,
                "error": {"type": "HostTargetUnavailable", "message": "Target unavailable."},
            }
        return {"ok": True, "host_navigation": target.model_dump()}

    return ToolDefinition(
        name="open_host_resource",
        description=(
            "Request that the host open an existing resource by verified type and ID. "
            "Use only when the user explicitly asks to open or navigate to a resource, never "
            "merely after a write. If the target ID is unknown, use a host lookup tool or ask. "
            "Do not invent IDs or URLs. Success offers a navigation action, not a guarantee "
            "that the browser has navigated."
        ),
        parameters=HostNavigationArguments.model_json_schema(),
        arguments_model=HostNavigationArguments,
        handler=open_resource,
        effect="control",
        resident=True,
        status_label="请求打开记录",
        result_presenter=lambda result: "可在宿主打开记录" if result.get("ok") else "无法打开记录",
    )
