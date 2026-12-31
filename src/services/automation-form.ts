import { patchAutomationFormSession } from "#/api/automation-form-session";
import type {
  AutomationSetupFormPatch,
  AutomationSetupPatchResult,
} from "#/api/automation-setup-types";
import type { AutomationFormUpdateAction } from "#/types/agent-server/core";

export function handleAutomationFormUpdateAction(
  action: AutomationFormUpdateAction,
  conversationId: string | null,
  eventId?: string | null,
  timestamp?: string,
): AutomationSetupPatchResult {
  if (!conversationId) {
    return { applied: [], skipped: [], duplicate: false };
  }

  // The agent may propose how an automation runs, but not what a run may
  // spend or which concurrency pool it joins: only the person sets those.
  const {
    runBudgetUsd: _runBudgetUsd,
    concurrencyPoolId: _concurrencyPoolId,
    ...fields
  } = action.fields as AutomationSetupFormPatch;

  return patchAutomationFormSession(conversationId, fields, {
    source: "agent",
    overwriteUserEdits: action.overwrite_user_edits === true,
    eventId,
    updatedAt: timestamp,
  });
}
