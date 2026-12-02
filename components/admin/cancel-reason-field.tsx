"use client";

// Same limit as the backend (OrderCancelRequestDTO: @NotBlank, @Size(max = 1000)).
export const CANCEL_REASON_MAX_LENGTH = 1000;

export function validateCancelReason(reason: string) {
  const clean = reason.trim();
  if (!clean) return "Indica o motivo do cancelamento.";
  if (clean.length > CANCEL_REASON_MAX_LENGTH) {
    return `O motivo deve ter no maximo ${CANCEL_REASON_MAX_LENGTH} caracteres.`;
  }
  return null;
}

export function CancelReasonField({
  id,
  value,
  error,
  disabled = false,
  onChange,
}: {
  id: string;
  value: string;
  error?: string | null;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const errorId = `${id}-error`;

  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-semibold text-[var(--color-text-primary)]">
        Motivo do cancelamento <span className="text-[var(--color-danger)]">*</span>
      </label>
      <textarea
        id={id}
        rows={4}
        value={value}
        disabled={disabled}
        required
        maxLength={CANCEL_REASON_MAX_LENGTH}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => onChange(event.target.value)}
        className="admin-input min-h-[110px] resize-y"
        placeholder="Ex: O cliente pediu para cancelar por telefone."
      />
      <div className="mt-2 flex items-start justify-between gap-3 text-xs text-[var(--color-text-secondary)]">
        <span>O cliente vai ver este motivo na mensagem de cancelamento.</span>
        <span className="shrink-0">
          {value.trim().length}/{CANCEL_REASON_MAX_LENGTH}
        </span>
      </div>
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="mt-3 rounded-2xl border border-[rgba(232,67,26,0.18)] bg-[rgba(232,67,26,0.08)] px-4 py-3 text-sm text-[var(--color-danger)]"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
