import React from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { I18nKey } from "#/i18n/declaration";
import XMarkIcon from "#/icons/x-mark.svg?react";
import { BrandButton } from "#/components/features/settings/brand-button";
import { ModalBackdrop } from "#/components/shared/modals/modal-backdrop";
import {
  MODAL_MAX_WIDTH_VIEWPORT,
  modalWidthClassName,
} from "#/components/shared/modals/modal-body";
import { modalTitleLgMediumClassName } from "#/utils/modal-classes";
import { cn } from "#/utils/utils";
import {
  getApiErrorMessage,
  getApiOrConnectionErrorMessage,
  hasApiErrorResponse,
} from "#/utils/api-error-message";
import { useAutomationPermissions } from "#/hooks/use-automation-permissions";
import { useDeploymentCapabilities } from "#/hooks/query/use-manifest-capabilities";
import {
  useConcurrencyPools,
  useConcurrencyPoolsSupported,
  useCreateConcurrencyPool,
  useDeleteConcurrencyPool,
  useUpdateConcurrencyPool,
} from "#/hooks/query/use-concurrency-pools";
import type { ConcurrencyPool } from "#/types/automation";

const MAX_NAME_LENGTH = 80;
const MIN_CONCURRENT_RUNS = 1;
const MAX_CONCURRENT_RUNS = 2147483647;

interface ConcurrencyPoolsModalProps {
  onClose: () => void;
}

interface PoolFormPayload {
  name: string;
  max_concurrent_runs: number;
}

interface PoolFormErrors {
  name: I18nKey | null;
  maxRuns: I18nKey | null;
}

/** Validates one pool form; field errors are I18n keys resolved at render. */
function validatePoolForm(
  rawName: string,
  rawMaxRuns: string,
): { errors: PoolFormErrors; payload: PoolFormPayload | null } {
  const errors: PoolFormErrors = { name: null, maxRuns: null };

  const name = rawName.trim();
  if (/\p{Cc}/u.test(rawName)) {
    errors.name = I18nKey.AUTOMATIONS$POOL_NAME_INVALID;
  } else if (name === "") {
    errors.name = I18nKey.AUTOMATIONS$POOL_NAME_REQUIRED;
  } else if (Array.from(name).length > MAX_NAME_LENGTH) {
    errors.name = I18nKey.AUTOMATIONS$POOL_NAME_TOO_LONG;
  }

  const maxText = rawMaxRuns.trim();
  let maxRuns: number | null = null;
  if (maxText === "") {
    errors.maxRuns = I18nKey.AUTOMATIONS$POOL_MAX_RUNS_REQUIRED;
  } else if (!/^\d+$/.test(maxText)) {
    errors.maxRuns = I18nKey.AUTOMATIONS$POOL_MAX_RUNS_INVALID;
  } else {
    const parsed = Number(maxText);
    if (
      !Number.isSafeInteger(parsed) ||
      parsed < MIN_CONCURRENT_RUNS ||
      parsed > MAX_CONCURRENT_RUNS
    ) {
      errors.maxRuns = I18nKey.AUTOMATIONS$POOL_MAX_RUNS_INVALID;
    } else {
      maxRuns = parsed;
    }
  }

  if (errors.name || errors.maxRuns || maxRuns === null) {
    return { errors, payload: null };
  }
  return {
    errors,
    payload: { name, max_concurrent_runs: maxRuns },
  };
}

/**
 * Turns a pool API failure into operator copy. The service's 409 reasons are
 * mapped to their specific explanation; any other answered error keeps the
 * server's detail, and a request with no answer gets the shared connection
 * wording instead of a raw transport message.
 */
function poolErrorMessage(
  error: unknown,
  fallbackKey: I18nKey,
  t: TFunction,
): string {
  const detail = hasApiErrorResponse(error)
    ? getApiErrorMessage(error, "").trim()
    : "";
  if (detail.includes("Concurrency pool name already exists")) {
    return t(I18nKey.AUTOMATIONS$POOL_ERROR_NAME_EXISTS);
  }
  if (
    detail.includes("Concurrency pool is in use") ||
    detail.includes("Cannot change concurrency pool while runs are running")
  ) {
    return t(I18nKey.AUTOMATIONS$POOL_ERROR_IN_USE);
  }
  return getApiOrConnectionErrorMessage(error, t(fallbackKey));
}

/** An error message that takes keyboard/screen-reader focus when it appears. */
function FocusedErrorAlert({
  message,
  testId,
  className,
}: {
  message: string;
  testId?: string;
  className?: string;
}) {
  const ref = React.useRef<HTMLParagraphElement>(null);

  React.useEffect(() => {
    ref.current?.focus();
  }, [message]);

  return (
    <p
      ref={ref}
      tabIndex={-1}
      role="alert"
      data-testid={testId}
      className={cn("text-sm text-status-error outline-none", className)}
    >
      {message}
    </p>
  );
}

interface PoolFormProps {
  idPrefix: string;
  formTestId: string;
  title?: string;
  initialName?: string;
  initialMaxRuns?: string;
  nameTestId: string;
  maxRunsTestId: string;
  submitLabel: string;
  submitTestId: string;
  pending: boolean;
  serverError: string | null;
  errorTestId?: string;
  autoFocusName?: boolean;
  onCancel?: () => void;
  cancelTestId?: string;
  onValuesChange?: () => void;
  onSubmit: (payload: PoolFormPayload) => void;
}

function PoolForm({
  idPrefix,
  formTestId,
  title,
  initialName = "",
  initialMaxRuns = "",
  nameTestId,
  maxRunsTestId,
  submitLabel,
  submitTestId,
  pending,
  serverError,
  errorTestId,
  autoFocusName = false,
  onCancel,
  cancelTestId,
  onValuesChange,
  onSubmit,
}: PoolFormProps) {
  const { t } = useTranslation("openhands");
  const [name, setName] = React.useState(initialName);
  const [maxRuns, setMaxRuns] = React.useState(initialMaxRuns);
  const [errors, setErrors] = React.useState<PoolFormErrors>({
    name: null,
    maxRuns: null,
  });
  const nameRef = React.useRef<HTMLInputElement>(null);
  const maxRunsRef = React.useRef<HTMLInputElement>(null);

  const nameInputId = `${idPrefix}-name`;
  const maxRunsInputId = `${idPrefix}-max-runs`;
  const nameErrorId = `${idPrefix}-name-error`;
  const maxRunsErrorId = `${idPrefix}-max-runs-error`;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const result = validatePoolForm(name, maxRuns);
    setErrors(result.errors);
    if (!result.payload) {
      if (result.errors.name) nameRef.current?.focus();
      else maxRunsRef.current?.focus();
      return;
    }
    onSubmit(result.payload);
  };

  return (
    <form
      data-testid={formTestId}
      noValidate
      onSubmit={handleSubmit}
      className="rounded-lg border border-border p-3 sm:p-4"
    >
      {title && <h3 className="text-sm font-medium text-content">{title}</h3>}
      <div className={cn("grid gap-3 sm:grid-cols-2", title && "mt-3")}>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={nameInputId} className="text-sm text-content">
            {t(I18nKey.AUTOMATIONS$POOL_NAME)}
          </label>
          <input
            ref={nameRef}
            id={nameInputId}
            data-testid={nameTestId}
            type="text"
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus={autoFocusName}
            value={name}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? nameErrorId : undefined}
            onChange={(event) => {
              setName(event.target.value);
              if (errors.name) setErrors((prev) => ({ ...prev, name: null }));
              onValuesChange?.();
            }}
            className={cn(
              "w-full rounded-lg border border-border bg-base-secondary px-3 py-2 text-sm text-content",
              errors.name && "border-danger",
            )}
          />
          {errors.name && (
            <p
              id={nameErrorId}
              role="alert"
              className="text-xs text-status-error"
            >
              {t(errors.name)}
            </p>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={maxRunsInputId} className="text-sm text-content">
            {t(I18nKey.AUTOMATIONS$POOL_MAX_RUNS)}
          </label>
          <input
            ref={maxRunsRef}
            id={maxRunsInputId}
            data-testid={maxRunsTestId}
            type="text"
            inputMode="numeric"
            value={maxRuns}
            aria-invalid={errors.maxRuns ? true : undefined}
            aria-describedby={errors.maxRuns ? maxRunsErrorId : undefined}
            onChange={(event) => {
              setMaxRuns(event.target.value);
              if (errors.maxRuns) {
                setErrors((prev) => ({ ...prev, maxRuns: null }));
              }
              onValuesChange?.();
            }}
            className={cn(
              "w-full rounded-lg border border-border bg-base-secondary px-3 py-2 text-sm text-content",
              errors.maxRuns && "border-danger",
            )}
          />
          {errors.maxRuns && (
            <p
              id={maxRunsErrorId}
              role="alert"
              className="text-xs text-status-error"
            >
              {t(errors.maxRuns)}
            </p>
          )}
        </div>
      </div>
      {serverError && (
        <FocusedErrorAlert
          message={serverError}
          testId={errorTestId}
          className="mt-3"
        />
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            data-testid={cancelTestId}
            onClick={onCancel}
            disabled={pending}
            className="rounded-lg border border-border px-4 py-2 text-sm text-contrast hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t(I18nKey.AUTOMATIONS$CANCEL)}
          </button>
        )}
        <BrandButton
          type="submit"
          variant="primary"
          testId={submitTestId}
          isDisabled={pending}
          aria-busy={pending}
        >
          {submitLabel}
        </BrandButton>
      </div>
    </form>
  );
}

interface PoolRowProps {
  pool: ConcurrencyPool;
  editing: boolean;
  confirmingDelete: boolean;
  busy: boolean;
  editError: string | null;
  deleteError: string | null;
  cancelDeleteRef: React.RefObject<HTMLButtonElement | null>;
  onEdit: (pool: ConcurrencyPool) => void;
  onCancelEdit: () => void;
  onSaveEdit: (pool: ConcurrencyPool, payload: PoolFormPayload) => void;
  onClearEditError: () => void;
  onDelete: (pool: ConcurrencyPool) => void;
  onConfirmDelete: (pool: ConcurrencyPool) => void;
  onCancelDelete: () => void;
}

function PoolRow({
  pool,
  editing,
  confirmingDelete,
  busy,
  editError,
  deleteError,
  cancelDeleteRef,
  onEdit,
  onCancelEdit,
  onSaveEdit,
  onClearEditError,
  onDelete,
  onConfirmDelete,
  onCancelDelete,
}: PoolRowProps) {
  const { t } = useTranslation("openhands");
  const overLimit = pool.running_count > pool.max_concurrent_runs;
  const editPrefix = `concurrency-pool-edit-${pool.id}`;

  return (
    <li
      data-testid={`concurrency-pool-row-${pool.id}`}
      className="rounded-lg border border-border"
    >
      {editing ? (
        <div className="p-2 sm:p-3">
          <PoolForm
            idPrefix={editPrefix}
            formTestId={`concurrency-pool-edit-form-${pool.id}`}
            title={t(I18nKey.AUTOMATIONS$POOL_EDIT_TITLE)}
            initialName={pool.name}
            initialMaxRuns={String(pool.max_concurrent_runs)}
            nameTestId={`concurrency-pool-edit-name-${pool.id}`}
            maxRunsTestId={`concurrency-pool-edit-max-runs-${pool.id}`}
            submitLabel={t(I18nKey.BUTTON$SAVE)}
            submitTestId={`concurrency-pool-save-${pool.id}`}
            pending={busy}
            serverError={editError}
            errorTestId={`concurrency-pool-edit-error-${pool.id}`}
            autoFocusName
            onCancel={onCancelEdit}
            cancelTestId={`concurrency-pool-cancel-${pool.id}`}
            onValuesChange={onClearEditError}
            onSubmit={(payload) => onSaveEdit(pool, payload)}
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3">
          <div className="min-w-0 flex-1 basis-40">
            <p
              data-testid={`concurrency-pool-name-${pool.id}`}
              className="break-words text-sm font-medium text-content"
            >
              {pool.name}
            </p>
          </div>
          <dl className="flex shrink-0 items-center gap-4 text-xs">
            <div className="flex items-baseline gap-1">
              <dt className="text-muted">
                {t(I18nKey.AUTOMATIONS$POOL_RUNNING)}
              </dt>
              <dd
                data-testid={`concurrency-pool-running-${pool.id}`}
                className={cn(
                  "text-sm font-medium",
                  overLimit ? "text-status-error" : "text-content",
                )}
              >
                {pool.running_count}/{pool.max_concurrent_runs}
              </dd>
            </div>
            <div className="flex items-baseline gap-1">
              <dt className="text-muted">
                {t(I18nKey.AUTOMATIONS$POOL_PENDING)}
              </dt>
              <dd
                data-testid={`concurrency-pool-pending-${pool.id}`}
                className="text-sm font-medium text-content"
              >
                {pool.pending_count}
              </dd>
            </div>
          </dl>
          {!confirmingDelete && (
            <div className="flex w-full shrink-0 justify-end gap-2 sm:w-auto">
              <BrandButton
                type="button"
                variant="secondary"
                testId={`concurrency-pool-edit-${pool.id}`}
                isDisabled={busy}
                ariaLabel={`${t(I18nKey.AUTOMATIONS$EDIT)} ${pool.name}`}
                className="whitespace-nowrap"
                onClick={() => onEdit(pool)}
              >
                {t(I18nKey.AUTOMATIONS$EDIT)}
              </BrandButton>
              <button
                type="button"
                data-testid={`concurrency-pool-delete-${pool.id}`}
                aria-label={`${t(I18nKey.AUTOMATIONS$DELETE)} ${pool.name}`}
                disabled={busy}
                onClick={() => onDelete(pool)}
                className="whitespace-nowrap rounded-lg border border-border px-4 py-2 text-sm text-status-error hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t(I18nKey.AUTOMATIONS$DELETE)}
              </button>
            </div>
          )}
        </div>
      )}
      {confirmingDelete && !editing && (
        <div
          data-testid={`concurrency-pool-delete-confirm-panel-${pool.id}`}
          className="border-t border-border px-3 py-3"
        >
          <p className="break-words text-sm text-content">
            {t(I18nKey.AUTOMATIONS$POOL_DELETE_MESSAGE, {
              name: pool.name,
            })}
          </p>
          {deleteError && (
            <FocusedErrorAlert
              message={deleteError}
              testId={`concurrency-pool-delete-error-${pool.id}`}
              className="mt-2"
            />
          )}
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button
              ref={cancelDeleteRef}
              type="button"
              data-testid={`concurrency-pool-delete-cancel-${pool.id}`}
              onClick={onCancelDelete}
              disabled={busy}
              className="rounded-lg border border-border px-4 py-2 text-sm text-contrast hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t(I18nKey.AUTOMATIONS$CANCEL)}
            </button>
            <BrandButton
              type="button"
              variant="danger"
              testId={`concurrency-pool-delete-confirm-${pool.id}`}
              isDisabled={busy}
              aria-busy={busy}
              onClick={() => onConfirmDelete(pool)}
            >
              {t(I18nKey.AUTOMATIONS$POOL_DELETE_CONFIRM)}
            </BrandButton>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Operator view for the organization's concurrency pools: shared limits that
 * automations wait on before their script starts. Mount only while open; the
 * list polls every three seconds so running and pending counts stay live.
 */
export function ConcurrencyPoolsModal({ onClose }: ConcurrencyPoolsModalProps) {
  const { t } = useTranslation("openhands");
  const { canManage, isLoading: isPermissionsLoading } =
    useAutomationPermissions();
  const capabilities = useDeploymentCapabilities({ enabled: canManage });
  const supported = useConcurrencyPoolsSupported();
  // While permissions or capabilities are still unresolved (for example right
  // after an org switch), keep showing loading instead of "unavailable".
  const isSupportUndecided =
    !supported &&
    (isPermissionsLoading || (canManage && capabilities.isLoading));
  const {
    data: pools,
    isLoading,
    isError,
    refetch,
  } = useConcurrencyPools({ enabled: supported, poll: true });
  const createPool = useCreateConcurrencyPool();
  const updatePool = useUpdateConcurrencyPool();
  const deletePool = useDeleteConcurrencyPool();

  const [creating, setCreating] = React.useState(false);
  const [createFormKey, setCreateFormKey] = React.useState(0);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editError, setEditError] = React.useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = React.useState<
    string | null
  >(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  const cancelDeleteRef = React.useRef<HTMLButtonElement>(null);
  const focusAfterEditRef = React.useRef<string | null>(null);
  const restoreDeleteFocusRef = React.useRef<string | null>(null);
  const focusAfterDeleteRef = React.useRef<string | null>(null);
  const restoreNewPoolFocusRef = React.useRef(false);

  const busy =
    createPool.isPending || updatePool.isPending || deletePool.isPending;

  // Opening a delete confirmation moves focus to its non-destructive choice;
  // cancelling hands it back to the Delete button that opened it.
  React.useEffect(() => {
    if (confirmingDeleteId) {
      cancelDeleteRef.current?.focus();
      return;
    }
    const id = restoreDeleteFocusRef.current;
    if (!id) return;
    restoreDeleteFocusRef.current = null;
    document
      .querySelector<HTMLButtonElement>(
        `[data-testid="concurrency-pool-delete-${id}"]`,
      )
      ?.focus();
  }, [confirmingDeleteId]);

  // Once an edit's save lands, the trigger button is rendered again; return
  // keyboard focus to it.
  React.useEffect(() => {
    if (editingId !== null) return;
    const id = focusAfterEditRef.current;
    if (!id) return;
    focusAfterEditRef.current = null;
    document
      .querySelector<HTMLButtonElement>(
        `[data-testid="concurrency-pool-edit-${id}"]`,
      )
      ?.focus();
  }, [editingId]);

  // After a successful delete the row (and the clicked button) is gone; land
  // focus on the next sensible control instead of dropping it.
  React.useEffect(() => {
    const id = focusAfterDeleteRef.current;
    if (!id) return;
    if (pools?.some((pool) => pool.id === id)) return;
    focusAfterDeleteRef.current = null;
    const next =
      document.querySelector<HTMLElement>(
        '[data-testid="concurrency-pool-new"]',
      ) ??
      document.querySelector<HTMLElement>(
        '[data-testid="concurrency-pool-name-input"]',
      );
    next?.focus();
  }, [pools]);

  // Closing the creation form (saved or cancelled) should not drop focus.
  React.useEffect(() => {
    if (creating || !restoreNewPoolFocusRef.current) return;
    restoreNewPoolFocusRef.current = false;
    document
      .querySelector<HTMLElement>('[data-testid="concurrency-pool-new"]')
      ?.focus();
  }, [creating, pools]);

  const handleClose = busy ? undefined : onClose;

  const handleCreate = (payload: PoolFormPayload) => {
    if (createPool.isPending) return;
    setCreateError(null);
    createPool.mutate(payload, {
      onSuccess: () => {
        restoreNewPoolFocusRef.current = true;
        setCreateError(null);
        setCreating(false);
        setCreateFormKey((key) => key + 1);
      },
      onError: (error) =>
        setCreateError(
          poolErrorMessage(error, I18nKey.AUTOMATIONS$POOL_ERROR_SAVE, t),
        ),
    });
  };

  const handleCancelCreate = () => {
    restoreNewPoolFocusRef.current = true;
    setCreating(false);
    setCreateError(null);
    setCreateFormKey((key) => key + 1);
  };

  const handleStartEdit = (pool: ConcurrencyPool) => {
    if (busy) return;
    setEditError(null);
    setConfirmingDeleteId(null);
    setDeleteError(null);
    setEditingId(pool.id);
  };

  const handleCancelEdit = () => {
    if (editingId) focusAfterEditRef.current = editingId;
    setEditingId(null);
    setEditError(null);
  };

  const handleSaveEdit = (pool: ConcurrencyPool, payload: PoolFormPayload) => {
    if (updatePool.isPending) return;
    setEditError(null);
    updatePool.mutate(
      {
        id: pool.id,
        patch: {
          name: payload.name,
          max_concurrent_runs: payload.max_concurrent_runs,
        },
      },
      {
        onSuccess: () => {
          focusAfterEditRef.current = pool.id;
          setEditError(null);
          setEditingId(null);
        },
        onError: (error) =>
          setEditError(
            poolErrorMessage(error, I18nKey.AUTOMATIONS$POOL_ERROR_SAVE, t),
          ),
      },
    );
  };

  const handleDeleteRequest = (pool: ConcurrencyPool) => {
    if (busy) return;
    setEditingId(null);
    setEditError(null);
    setDeleteError(null);
    setConfirmingDeleteId(pool.id);
  };

  const handleCancelDelete = () => {
    restoreDeleteFocusRef.current = confirmingDeleteId;
    setConfirmingDeleteId(null);
    setDeleteError(null);
  };

  const handleConfirmDelete = (pool: ConcurrencyPool) => {
    if (deletePool.isPending) return;
    setDeleteError(null);
    deletePool.mutate(pool.id, {
      onSuccess: () => {
        focusAfterDeleteRef.current = pool.id;
        setDeleteError(null);
        setConfirmingDeleteId(null);
      },
      onError: (error) =>
        setDeleteError(
          poolErrorMessage(error, I18nKey.AUTOMATIONS$POOL_ERROR_DELETE, t),
        ),
    });
  };

  const title = t(I18nKey.AUTOMATIONS$POOL_TITLE);

  return (
    <ModalBackdrop onClose={handleClose} aria-label={title}>
      <div
        data-testid="concurrency-pools-modal"
        className={cn(
          "relative max-h-dvh w-full overflow-y-auto rounded-xl border border-border bg-surface p-6",
          modalWidthClassName("md"),
          MODAL_MAX_WIDTH_VIEWPORT,
        )}
      >
        <button
          type="button"
          data-testid="concurrency-pool-close"
          onClick={onClose}
          disabled={busy}
          className="absolute right-4 top-4 text-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          aria-label={t(I18nKey.BUTTON$CLOSE)}
        >
          <XMarkIcon className="size-5" />
        </button>
        <h2 className={cn(modalTitleLgMediumClassName, "pr-8")}>{title}</h2>
        <p className="mt-2 text-sm text-muted">
          {t(I18nKey.AUTOMATIONS$POOL_DESCRIPTION)}
        </p>

        {!supported && !isSupportUndecided ? (
          <p
            data-testid="concurrency-pools-unavailable"
            className="mt-4 text-sm text-muted"
          >
            {t(I18nKey.AUTOMATIONS$POOL_UNAVAILABLE)}
          </p>
        ) : isSupportUndecided ||
          isLoading ||
          (pools === undefined && !isError) ? (
          <p
            role="status"
            data-testid="concurrency-pools-loading"
            className="mt-4 text-sm text-muted"
          >
            {t(I18nKey.AUTOMATIONS$POOL_LOADING)}
          </p>
        ) : pools === undefined ? (
          <div
            data-testid="concurrency-pools-load-error"
            className="mt-4 flex flex-wrap items-center gap-3 text-sm text-status-error"
          >
            <span>{t(I18nKey.AUTOMATIONS$POOL_LOAD_ERROR)}</span>
            <BrandButton
              type="button"
              variant="secondary"
              testId="concurrency-pool-retry"
              onClick={() => void refetch()}
            >
              {t(I18nKey.BUTTON$RETRY)}
            </BrandButton>
          </div>
        ) : (
          <div className="mt-4">
            {isError && pools !== undefined && (
              <div
                role="alert"
                className="mb-3 flex flex-wrap items-center gap-3 text-sm text-status-error"
              >
                <span>{t(I18nKey.AUTOMATIONS$POOL_LOAD_ERROR)}</span>
                <BrandButton
                  type="button"
                  variant="secondary"
                  testId="concurrency-pool-retry"
                  onClick={() => void refetch()}
                >
                  {t(I18nKey.BUTTON$RETRY)}
                </BrandButton>
              </div>
            )}

            {pools.length === 0 ? (
              <>
                <p
                  data-testid="concurrency-pools-empty"
                  className="text-sm text-muted"
                >
                  {t(I18nKey.AUTOMATIONS$POOL_EMPTY)}
                </p>
                <div className="mt-3">
                  <PoolForm
                    key={createFormKey}
                    idPrefix="concurrency-pool-create"
                    formTestId="concurrency-pool-create-form"
                    title={t(I18nKey.AUTOMATIONS$POOL_NEW_TITLE)}
                    nameTestId="concurrency-pool-name-input"
                    maxRunsTestId="concurrency-pool-max-runs-input"
                    submitLabel={t(I18nKey.AUTOMATIONS$POOL_CREATE)}
                    submitTestId="concurrency-pool-create-submit"
                    pending={createPool.isPending}
                    serverError={createError}
                    errorTestId="concurrency-pool-create-error"
                    autoFocusName
                    onValuesChange={() => {
                      if (createError) setCreateError(null);
                    }}
                    onSubmit={handleCreate}
                  />
                </div>
              </>
            ) : (
              <>
                {creating ? (
                  <PoolForm
                    key={createFormKey}
                    idPrefix="concurrency-pool-create"
                    formTestId="concurrency-pool-create-form"
                    title={t(I18nKey.AUTOMATIONS$POOL_NEW_TITLE)}
                    nameTestId="concurrency-pool-name-input"
                    maxRunsTestId="concurrency-pool-max-runs-input"
                    submitLabel={t(I18nKey.AUTOMATIONS$POOL_CREATE)}
                    submitTestId="concurrency-pool-create-submit"
                    pending={createPool.isPending}
                    serverError={createError}
                    errorTestId="concurrency-pool-create-error"
                    autoFocusName
                    onCancel={handleCancelCreate}
                    cancelTestId="concurrency-pool-create-cancel"
                    onValuesChange={() => {
                      if (createError) setCreateError(null);
                    }}
                    onSubmit={handleCreate}
                  />
                ) : (
                  <div className="flex justify-end">
                    <BrandButton
                      type="button"
                      variant="secondary"
                      testId="concurrency-pool-new"
                      isDisabled={busy}
                      onClick={() => {
                        setCreateError(null);
                        setCreating(true);
                      }}
                    >
                      {t(I18nKey.AUTOMATIONS$POOL_NEW_TITLE)}
                    </BrandButton>
                  </div>
                )}
                <ul aria-label={title} className="mt-3 flex flex-col gap-2">
                  {pools.map((pool) => (
                    <PoolRow
                      key={pool.id}
                      pool={pool}
                      editing={editingId === pool.id}
                      confirmingDelete={confirmingDeleteId === pool.id}
                      busy={busy}
                      editError={editingId === pool.id ? editError : null}
                      deleteError={
                        confirmingDeleteId === pool.id ? deleteError : null
                      }
                      cancelDeleteRef={cancelDeleteRef}
                      onEdit={handleStartEdit}
                      onCancelEdit={handleCancelEdit}
                      onSaveEdit={handleSaveEdit}
                      onClearEditError={() => {
                        if (editError) setEditError(null);
                      }}
                      onDelete={handleDeleteRequest}
                      onConfirmDelete={handleConfirmDelete}
                      onCancelDelete={handleCancelDelete}
                    />
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </ModalBackdrop>
  );
}
