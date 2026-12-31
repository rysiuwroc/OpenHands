import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import AutomationService from "#/api/automation-service/automation-service.api";
import { useActiveBackend } from "#/contexts/active-backend-context";
import { useAutomationPermissions } from "#/hooks/use-automation-permissions";
import type {
  ConcurrencyPoolCreateRequest,
  ConcurrencyPoolUpdateRequest,
} from "#/types/automation";
import {
  AUTOMATION_DETAIL_QUERY_KEY,
  AUTOMATION_RUNS_QUERY_KEY,
} from "./use-automation-detail";
import { useDeploymentCapabilities } from "./use-manifest-capabilities";

export const CONCURRENCY_POOLS_QUERY_KEY = ["concurrency-pools"] as const;

/**
 * Whether the active deployment can serve concurrency pools for a caller who
 * may manage automations: the service advertises `concurrencyPools` and the
 * caller holds `manage_automations` (always true on a local backend).
 */
export function useConcurrencyPoolsSupported(): boolean {
  const { canManage } = useAutomationPermissions();
  const capabilities = useDeploymentCapabilities({ enabled: canManage });
  return (
    canManage && AutomationService.supportsConcurrencyPools(capabilities.data)
  );
}

/**
 * The org's concurrency pools, with their running and pending counts. Gated on
 * support, so an older service or a caller without `manage_automations` never
 * asks for the list. A modal that stays open passes `poll` to refresh the
 * counts every three seconds; without it the list is fetched once per mount.
 */
export function useConcurrencyPools({
  enabled = true,
  poll = false,
}: { enabled?: boolean; poll?: boolean } = {}) {
  const active = useActiveBackend();
  const supported = useConcurrencyPoolsSupported();
  return useQuery({
    queryKey: [...CONCURRENCY_POOLS_QUERY_KEY, active.backend.id, active.orgId],
    queryFn: () => AutomationService.listConcurrencyPools(),
    select: (response) => response.items,
    staleTime: 0,
    enabled: enabled && supported,
    refetchInterval: poll ? 3000 : false,
  });
}

/**
 * Refresh what a pool change can alter in the active organization only: the
 * pool list and its counts, each automation's details, and each automation's
 * run history (a full pool is reported on pending runs there).
 */
function invalidatePoolViewsForActiveBackend(
  queryClient: QueryClient,
  backendId: string,
  orgId: string | null,
) {
  queryClient.invalidateQueries({
    queryKey: [...CONCURRENCY_POOLS_QUERY_KEY, backendId, orgId],
  });
  queryClient.invalidateQueries({
    predicate: (query) => {
      const [kind, , queryBackendId, queryOrgId] = query.queryKey;
      return (
        kind === AUTOMATION_DETAIL_QUERY_KEY[0] &&
        queryBackendId === backendId &&
        queryOrgId === orgId
      );
    },
  });
  queryClient.invalidateQueries({
    predicate: (query) => {
      const [kind, , , queryBackendId, queryOrgId] = query.queryKey;
      return (
        kind === AUTOMATION_RUNS_QUERY_KEY[0] &&
        queryBackendId === backendId &&
        queryOrgId === orgId
      );
    },
  });
}

function useActiveScope() {
  const active = useActiveBackend();
  return { backendId: active.backend.id, orgId: active.orgId };
}

export function useCreateConcurrencyPool() {
  const queryClient = useQueryClient();
  const { backendId, orgId } = useActiveScope();
  return useMutation({
    mutationFn: (input: ConcurrencyPoolCreateRequest) =>
      AutomationService.createConcurrencyPool(input),
    meta: { disableToast: true },
    onSuccess: () => {
      invalidatePoolViewsForActiveBackend(queryClient, backendId, orgId);
    },
  });
}

export function useUpdateConcurrencyPool() {
  const queryClient = useQueryClient();
  const { backendId, orgId } = useActiveScope();
  return useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: ConcurrencyPoolUpdateRequest;
    }) => AutomationService.updateConcurrencyPool(id, patch),
    meta: { disableToast: true },
    onSuccess: () => {
      invalidatePoolViewsForActiveBackend(queryClient, backendId, orgId);
    },
  });
}

export function useDeleteConcurrencyPool() {
  const queryClient = useQueryClient();
  const { backendId, orgId } = useActiveScope();
  return useMutation({
    mutationFn: (id: string) => AutomationService.deleteConcurrencyPool(id),
    meta: { disableToast: true },
    onSuccess: () => {
      invalidatePoolViewsForActiveBackend(queryClient, backendId, orgId);
    },
  });
}
