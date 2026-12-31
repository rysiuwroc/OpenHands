import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HttpError } from "@openhands/typescript-client";
import { I18nKey } from "#/i18n/declaration";
import AutomationService from "#/api/automation-service/automation-service.api";
import { ConcurrencyPoolsModal } from "#/components/features/automations/concurrency-pools-modal";
import { ActiveBackendProvider } from "#/contexts/active-backend-context";
import {
  __resetActiveStoreForTests,
  getActiveBackend,
  setActiveSelection,
  setRegisteredBackends,
} from "#/api/backend-registry/active-store";
import { getCloudOrganizationMe } from "#/api/cloud/organization-service.api";
import type { Backend } from "#/api/backend-registry/types";
import type { ConcurrencyPool } from "#/types/automation";
import { AUTOMATION_RUNS_QUERY_KEY } from "#/hooks/query/use-automation-detail";

vi.mock("#/api/cloud/organization-service.api", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("#/api/cloud/organization-service.api")
  >()),
  getCloudOrganizationMe: vi.fn(),
}));

vi.mock("#/api/automation-service/automation-service.api", () => ({
  default: {
    getCapabilities: vi.fn(),
    supportsConcurrencyPools: vi.fn(),
    listConcurrencyPools: vi.fn(),
    createConcurrencyPool: vi.fn(),
    updateConcurrencyPool: vi.fn(),
    deleteConcurrencyPool: vi.fn(),
  },
}));

const localBackend: Backend = {
  id: "local-1",
  name: "Local",
  host: "http://localhost:8000",
  apiKey: "session-key",
  kind: "local",
};

const cloudBackend: Backend = {
  id: "cloud-1",
  name: "Cloud",
  host: "https://app.all-hands.dev",
  apiKey: "cloud-key",
  kind: "cloud",
};

function makePool(overrides: Partial<ConcurrencyPool> = {}): ConcurrencyPool {
  return {
    id: "pool-1",
    name: "ai-agents",
    max_concurrent_runs: 4,
    running_count: 1,
    pending_count: 2,
    ...overrides,
  };
}

function capabilities(features: string[]) {
  return {
    ready: true,
    features,
    triggerKinds: ["cron", "event"],
    eventSources: [],
    eventTypes: [],
    triggers: {},
  };
}

function renderModal() {
  const onClose = vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <ActiveBackendProvider>
        <ConcurrencyPoolsModal onClose={onClose} />
      </ActiveBackendProvider>
    </QueryClientProvider>,
  );
  return { ...view, onClose, client };
}

beforeEach(() => {
  window.localStorage.clear();
  __resetActiveStoreForTests();
  setRegisteredBackends([localBackend]);
  setActiveSelection({ backendId: localBackend.id });
  window.history.replaceState({}, "", "/automations");

  vi.mocked(getCloudOrganizationMe).mockReset();
  vi.mocked(AutomationService.getCapabilities).mockReset();
  vi.mocked(AutomationService.getCapabilities).mockResolvedValue(
    capabilities(["concurrencyPools"]),
  );
  vi.mocked(AutomationService.supportsConcurrencyPools).mockReset();
  vi.mocked(AutomationService.supportsConcurrencyPools).mockImplementation(
    (caps) => Boolean(caps?.features?.includes("concurrencyPools")),
  );
  vi.mocked(AutomationService.listConcurrencyPools).mockReset();
  vi.mocked(AutomationService.listConcurrencyPools).mockResolvedValue({
    items: [],
  });
  vi.mocked(AutomationService.createConcurrencyPool).mockReset();
  vi.mocked(AutomationService.updateConcurrencyPool).mockReset();
  vi.mocked(AutomationService.deleteConcurrencyPool).mockReset();
});

afterEach(() => {
  window.localStorage.clear();
  __resetActiveStoreForTests();
});

describe("ConcurrencyPoolsModal", () => {
  it("shows an empty creation form with blank fields and validates before sending", async () => {
    const user = userEvent.setup();
    renderModal();

    await screen.findByTestId("concurrency-pools-empty");
    const nameInput = screen.getByTestId("concurrency-pool-name-input");
    const maxInput = screen.getByTestId("concurrency-pool-max-runs-input");
    expect(nameInput).toHaveValue("");
    expect(maxInput).toHaveValue("");
    expect(screen.getByTestId("concurrency-pools-empty")).toHaveTextContent(
      I18nKey.AUTOMATIONS$POOL_EMPTY,
    );

    const submit = screen.getByTestId("concurrency-pool-create-submit");
    await user.click(submit);

    expect(
      screen.getByText(I18nKey.AUTOMATIONS$POOL_NAME_REQUIRED),
    ).toBeInTheDocument();
    expect(
      screen.getByText(I18nKey.AUTOMATIONS$POOL_MAX_RUNS_REQUIRED),
    ).toBeInTheDocument();
    expect(nameInput).toHaveFocus();
    expect(nameInput).toHaveAttribute("aria-invalid", "true");
    expect(nameInput).toHaveAttribute(
      "aria-describedby",
      "concurrency-pool-create-name-error",
    );
    expect(maxInput).toHaveAttribute("aria-invalid", "true");
    expect(maxInput).toHaveAttribute(
      "aria-describedby",
      "concurrency-pool-create-max-runs-error",
    );
    expect(AutomationService.createConcurrencyPool).not.toHaveBeenCalled();

    fireEvent.change(nameInput, { target: { value: "bad\u0007name" } });
    await user.type(maxInput, "4");
    await user.click(submit);
    expect(
      screen.getByText(I18nKey.AUTOMATIONS$POOL_NAME_INVALID),
    ).toBeInTheDocument();
    expect(nameInput).toHaveFocus();
    expect(AutomationService.createConcurrencyPool).not.toHaveBeenCalled();

    fireEvent.change(nameInput, { target: { value: "x".repeat(81) } });
    fireEvent.change(maxInput, { target: { value: "1.5" } });
    await user.click(submit);
    expect(
      screen.getByText(I18nKey.AUTOMATIONS$POOL_NAME_TOO_LONG),
    ).toBeInTheDocument();
    expect(
      screen.getByText(I18nKey.AUTOMATIONS$POOL_MAX_RUNS_INVALID),
    ).toBeInTheDocument();
    expect(nameInput).toHaveFocus();
    expect(AutomationService.createConcurrencyPool).not.toHaveBeenCalled();

    fireEvent.change(nameInput, { target: { value: "ai-agents" } });
    fireEvent.change(maxInput, { target: { value: "0" } });
    await user.click(submit);
    expect(
      screen.getByText(I18nKey.AUTOMATIONS$POOL_MAX_RUNS_INVALID),
    ).toBeInTheDocument();
    expect(maxInput).toHaveFocus();
    expect(AutomationService.createConcurrencyPool).not.toHaveBeenCalled();

    fireEvent.change(maxInput, { target: { value: "2147483648" } });
    await user.click(submit);
    expect(maxInput).toHaveFocus();
    expect(AutomationService.createConcurrencyPool).not.toHaveBeenCalled();

    vi.mocked(AutomationService.createConcurrencyPool).mockReturnValue(
      new Promise(() => {}),
    );

    fireEvent.change(maxInput, { target: { value: "2147483647" } });
    await user.click(submit);
    expect(AutomationService.createConcurrencyPool).toHaveBeenCalledWith({
      name: "ai-agents",
      max_concurrent_runs: 2147483647,
    });
  });

  it("shows the duplicate-name 409 on create and keeps the typed values", async () => {
    const user = userEvent.setup();
    vi.mocked(AutomationService.createConcurrencyPool).mockRejectedValue(
      new HttpError(409, "Conflict", {
        detail: "Concurrency pool name already exists",
      }),
    );
    renderModal();

    await screen.findByTestId("concurrency-pools-empty");
    const nameInput = screen.getByTestId("concurrency-pool-name-input");
    const maxInput = screen.getByTestId("concurrency-pool-max-runs-input");
    await user.type(nameInput, "taken");
    await user.type(maxInput, "3");
    await user.click(screen.getByTestId("concurrency-pool-create-submit"));

    const error = await screen.findByTestId("concurrency-pool-create-error");
    expect(error).toHaveTextContent(I18nKey.AUTOMATIONS$POOL_ERROR_NAME_EXISTS);
    expect(error).toHaveFocus();
    expect(nameInput).toHaveValue("taken");
    expect(maxInput).toHaveValue("3");
    expect(screen.getByTestId("concurrency-pools-empty")).toBeInTheDocument();
    expect(
      AutomationService.createConcurrencyPool,
    ).toHaveBeenCalledExactlyOnceWith({
      name: "taken",
      max_concurrent_runs: 3,
    });
  });

  it("creates once while in flight and shows the refreshed pool", async () => {
    const user = userEvent.setup();
    const created = makePool({
      id: "pool-new",
      name: "ai-agents",
      max_concurrent_runs: 4,
      running_count: 0,
      pending_count: 0,
    });
    let resolveCreate: (pool: ConcurrencyPool) => void = () => {};
    vi.mocked(AutomationService.createConcurrencyPool).mockImplementation(
      () =>
        new Promise<ConcurrencyPool>((resolve) => {
          resolveCreate = resolve;
        }),
    );
    vi.mocked(AutomationService.listConcurrencyPools)
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValue({ items: [created] });
    renderModal();

    await screen.findByTestId("concurrency-pools-empty");
    await user.type(
      screen.getByTestId("concurrency-pool-name-input"),
      "  ai-agents  ",
    );
    await user.type(screen.getByTestId("concurrency-pool-max-runs-input"), "4");
    const submit = screen.getByTestId("concurrency-pool-create-submit");
    await user.click(submit);

    expect(
      AutomationService.createConcurrencyPool,
    ).toHaveBeenCalledExactlyOnceWith({
      name: "ai-agents",
      max_concurrent_runs: 4,
    });
    expect(submit).toBeDisabled();
    expect(submit).toHaveAttribute("aria-busy", "true");
    await user.click(submit);
    expect(AutomationService.createConcurrencyPool).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveCreate(created);
    });

    const row = await screen.findByTestId("concurrency-pool-row-pool-new");
    expect(
      within(row).getByTestId("concurrency-pool-name-pool-new"),
    ).toHaveTextContent("ai-agents");
    expect(
      within(row).getByTestId("concurrency-pool-running-pool-new"),
    ).toHaveTextContent("0/4");
    expect(
      within(row).getByTestId("concurrency-pool-pending-pool-new"),
    ).toHaveTextContent("0");
    expect(screen.queryByTestId("concurrency-pools-empty")).toBeNull();
  });

  it("edits in place, allows lowering below occupancy, and keeps values on a duplicate-name 409", async () => {
    const user = userEvent.setup();
    const pool = makePool({
      id: "pool-1",
      name: "ai-agents",
      max_concurrent_runs: 4,
      running_count: 4,
      pending_count: 1,
    });
    const updated = { ...pool, name: "renamed", max_concurrent_runs: 2 };
    vi.mocked(AutomationService.listConcurrencyPools)
      .mockResolvedValueOnce({ items: [pool] })
      .mockResolvedValue({ items: [updated] });
    vi.mocked(AutomationService.updateConcurrencyPool)
      .mockRejectedValueOnce(
        new HttpError(409, "Conflict", {
          detail: "Concurrency pool name already exists",
        }),
      )
      .mockResolvedValueOnce(updated);
    const { client } = renderModal();

    const activeRunsKey = [
      ...AUTOMATION_RUNS_QUERY_KEY,
      "automation-1",
      { limit: 20, offset: 0 },
      localBackend.id,
      null,
    ];
    const otherOrgRunsKey = [
      ...AUTOMATION_RUNS_QUERY_KEY,
      "automation-1",
      { limit: 20, offset: 0 },
      localBackend.id,
      "org-other",
    ];
    const otherBackendRunsKey = [
      ...AUTOMATION_RUNS_QUERY_KEY,
      "automation-1",
      { limit: 20, offset: 0 },
      cloudBackend.id,
      null,
    ];
    for (const key of [activeRunsKey, otherOrgRunsKey, otherBackendRunsKey]) {
      client.setQueryData(key, { runs: [] });
    }

    const row = await screen.findByTestId("concurrency-pool-row-pool-1");
    expect(
      within(row).getByTestId("concurrency-pool-running-pool-1"),
    ).toHaveTextContent("4/4");
    await user.click(within(row).getByTestId("concurrency-pool-edit-pool-1"));

    const nameInput = screen.getByTestId("concurrency-pool-edit-name-pool-1");
    const maxInput = screen.getByTestId(
      "concurrency-pool-edit-max-runs-pool-1",
    );
    expect(nameInput).toHaveValue("ai-agents");
    expect(maxInput).toHaveValue("4");
    expect(nameInput).toHaveFocus();

    await user.clear(nameInput);
    await user.type(nameInput, "renamed");
    await user.clear(maxInput);
    await user.type(maxInput, "2");
    await user.click(screen.getByTestId("concurrency-pool-save-pool-1"));

    const conflict = await screen.findByTestId(
      "concurrency-pool-edit-error-pool-1",
    );
    expect(conflict).toHaveTextContent(
      I18nKey.AUTOMATIONS$POOL_ERROR_NAME_EXISTS,
    );
    expect(conflict).toHaveFocus();
    expect(screen.getByTestId("concurrency-pool-edit-name-pool-1")).toHaveValue(
      "renamed",
    );
    expect(
      screen.getByTestId("concurrency-pool-edit-max-runs-pool-1"),
    ).toHaveValue("2");
    expect(client.getQueryState(activeRunsKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(otherOrgRunsKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(otherBackendRunsKey)?.isInvalidated).toBe(
      false,
    );
    expect(AutomationService.updateConcurrencyPool).toHaveBeenLastCalledWith(
      "pool-1",
      { name: "renamed", max_concurrent_runs: 2 },
    );

    await user.click(screen.getByTestId("concurrency-pool-save-pool-1"));
    await waitFor(() =>
      expect(
        screen.queryByTestId("concurrency-pool-edit-form-pool-1"),
      ).toBeNull(),
    );
    const refreshed = await screen.findByTestId("concurrency-pool-row-pool-1");
    expect(
      within(refreshed).getByTestId("concurrency-pool-name-pool-1"),
    ).toHaveTextContent("renamed");
    expect(
      within(refreshed).getByTestId("concurrency-pool-running-pool-1"),
    ).toHaveTextContent("4/2");
    await waitFor(() =>
      expect(screen.getByTestId("concurrency-pool-edit-pool-1")).toHaveFocus(),
    );
    await waitFor(() =>
      expect(client.getQueryState(activeRunsKey)?.isInvalidated).toBe(true),
    );
    expect(client.getQueryState(otherOrgRunsKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(otherBackendRunsKey)?.isInvalidated).toBe(
      false,
    );
  });

  it("confirms deletion with the pool name, keeps the pool on an in-use 409, and removes it afterwards", async () => {
    const user = userEvent.setup();
    const pool = makePool({ id: "pool-1", name: "ai-agents" });
    vi.mocked(AutomationService.listConcurrencyPools)
      .mockResolvedValueOnce({ items: [pool] })
      .mockResolvedValue({ items: [] });
    vi.mocked(AutomationService.deleteConcurrencyPool)
      .mockRejectedValueOnce(
        new HttpError(409, "Conflict", {
          detail: "Concurrency pool is in use",
        }),
      )
      .mockResolvedValueOnce(undefined);
    renderModal();

    await screen.findByTestId("concurrency-pool-row-pool-1");
    await user.click(screen.getByTestId("concurrency-pool-delete-pool-1"));
    const confirmation = screen.getByTestId(
      "concurrency-pool-delete-confirm-panel-pool-1",
    );
    expect(confirmation).toHaveTextContent(
      I18nKey.AUTOMATIONS$POOL_DELETE_MESSAGE,
    );
    const cancel = screen.getByTestId("concurrency-pool-delete-cancel-pool-1");
    expect(cancel).toHaveFocus();
    await user.click(cancel);
    expect(
      screen.queryByTestId("concurrency-pool-delete-confirm-pool-1"),
    ).toBeNull();
    await waitFor(() =>
      expect(
        screen.getByTestId("concurrency-pool-delete-pool-1"),
      ).toHaveFocus(),
    );

    await user.click(screen.getByTestId("concurrency-pool-delete-pool-1"));
    await user.click(
      screen.getByTestId("concurrency-pool-delete-confirm-pool-1"),
    );
    const error = await screen.findByTestId(
      "concurrency-pool-delete-error-pool-1",
    );
    expect(error).toHaveTextContent(I18nKey.AUTOMATIONS$POOL_ERROR_IN_USE);
    expect(error).toHaveFocus();
    expect(
      screen.getByTestId("concurrency-pool-row-pool-1"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("concurrency-pool-delete-confirm-pool-1"),
    ).toBeInTheDocument();
    expect(
      AutomationService.deleteConcurrencyPool,
    ).toHaveBeenCalledExactlyOnceWith("pool-1");

    await user.click(
      screen.getByTestId("concurrency-pool-delete-confirm-pool-1"),
    );
    await screen.findByTestId("concurrency-pools-empty");
    expect(screen.queryByTestId("concurrency-pool-row-pool-1")).toBeNull();
    expect(
      screen.getByTestId("concurrency-pool-name-input"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("concurrency-pool-name-input")).toHaveFocus(),
    );
  });

  it("offers Retry instead of an empty creation form when the list cannot connect", async () => {
    const user = userEvent.setup();
    vi.mocked(AutomationService.listConcurrencyPools)
      .mockRejectedValueOnce(new Error("Network Error"))
      .mockResolvedValueOnce({ items: [makePool()] });
    renderModal();

    const loadError = await screen.findByTestId("concurrency-pools-load-error");
    expect(loadError).toHaveTextContent(I18nKey.AUTOMATIONS$POOL_LOAD_ERROR);
    expect(screen.queryByTestId("concurrency-pools-empty")).toBeNull();
    expect(screen.queryByTestId("concurrency-pool-name-input")).toBeNull();

    await user.click(screen.getByTestId("concurrency-pool-retry"));
    expect(
      await screen.findByTestId("concurrency-pool-row-pool-1"),
    ).toBeInTheDocument();
  });

  it("refreshes counts every three seconds without overwriting a typed pool name", async () => {
    vi.mocked(AutomationService.listConcurrencyPools)
      .mockResolvedValueOnce({
        items: [makePool({ running_count: 0, pending_count: 0 })],
      })
      .mockResolvedValueOnce({
        items: [makePool({ running_count: 2, pending_count: 1 })],
      });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({
        advanceTimers: vi.advanceTimersByTime,
      });
      renderModal();
      expect(
        await screen.findByTestId("concurrency-pool-running-pool-1"),
      ).toHaveTextContent("0/4");

      await user.click(await screen.findByTestId("concurrency-pool-new"));
      const nameInput = screen.getByTestId("concurrency-pool-name-input");
      await user.type(nameInput, "ai-agents");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      await waitFor(() =>
        expect(AutomationService.listConcurrencyPools).toHaveBeenCalledTimes(2),
      );
      await waitFor(() =>
        expect(
          screen.getByTestId("concurrency-pool-running-pool-1"),
        ).toHaveTextContent("2/4"),
      );
      expect(
        screen.getByTestId("concurrency-pool-pending-pool-1"),
      ).toHaveTextContent("1");
      expect(nameInput).toHaveValue("ai-agents");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows unavailable and never lists pools when the service lacks the capability", async () => {
    vi.mocked(AutomationService.getCapabilities).mockResolvedValue(
      capabilities([]),
    );
    renderModal();

    expect(
      await screen.findByTestId("concurrency-pools-unavailable"),
    ).toHaveTextContent(I18nKey.AUTOMATIONS$POOL_UNAVAILABLE);
    expect(AutomationService.listConcurrencyPools).not.toHaveBeenCalled();
  });

  it("does not list pools for a cloud member without manage_automations", async () => {
    setRegisteredBackends([cloudBackend]);
    setActiveSelection({ backendId: cloudBackend.id, orgId: "org-1" });
    vi.mocked(getCloudOrganizationMe).mockImplementation(async (orgId) => ({
      orgId,
      userId: "user-1",
      role: "member",
      permissions: ["view_automations"],
    }));
    renderModal();

    expect(
      await screen.findByTestId("concurrency-pools-unavailable"),
    ).toHaveTextContent(I18nKey.AUTOMATIONS$POOL_UNAVAILABLE);
    expect(AutomationService.supportsConcurrencyPools).not.toHaveBeenCalled();
    expect(AutomationService.listConcurrencyPools).not.toHaveBeenCalled();
  });

  it("never shows the previous organization's pools after an organization switch", async () => {
    setRegisteredBackends([cloudBackend]);
    setActiveSelection({ backendId: cloudBackend.id, orgId: "org-a" });
    vi.mocked(getCloudOrganizationMe).mockImplementation(async (orgId) => ({
      orgId,
      userId: "user-1",
      role: "admin",
      permissions: ["view_automations", "manage_automations"],
    }));
    const poolA = makePool({ id: "pool-a", name: "alpha-pool" });
    const poolB = makePool({ id: "pool-b", name: "beta-pool" });
    let resolveOrgB: (value: { items: ConcurrencyPool[] }) => void = () => {};
    vi.mocked(AutomationService.listConcurrencyPools).mockImplementation(() => {
      if (getActiveBackend().orgId === "org-b") {
        return new Promise<{ items: ConcurrencyPool[] }>((resolve) => {
          resolveOrgB = resolve;
        });
      }
      return Promise.resolve({ items: [poolA] });
    });
    renderModal();

    expect(await screen.findByText("alpha-pool")).toBeInTheDocument();
    act(() => {
      setActiveSelection({ backendId: cloudBackend.id, orgId: "org-b" });
    });
    await waitFor(() => expect(screen.queryByText("alpha-pool")).toBeNull());
    expect(screen.queryByText("beta-pool")).toBeNull();
    await waitFor(() =>
      expect(AutomationService.listConcurrencyPools).toHaveBeenCalledTimes(2),
    );
    await act(async () => {
      resolveOrgB({ items: [poolB] });
    });

    expect(await screen.findByText("beta-pool")).toBeInTheDocument();
    expect(screen.queryByText("alpha-pool")).toBeNull();

    act(() => {
      setActiveSelection({ backendId: cloudBackend.id, orgId: "org-a" });
    });
    expect(await screen.findByText("alpha-pool")).toBeInTheDocument();
    expect(screen.queryByText("beta-pool")).toBeNull();
  });
});
