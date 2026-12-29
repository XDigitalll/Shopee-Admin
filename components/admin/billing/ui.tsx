"use client";

import { useEffect, useState, type ReactNode } from "react";

import { ActionError, AdminConfirmDialog } from "@/components/admin/feedback-state";
import { adminApiFetch } from "@/lib/admin/api-client";
import { idempotencyKeyFor, payloadSignature, releaseIdempotencyKey, statusMeta, type Money, type Tone } from "@/lib/admin/billing";
import { formatMoney } from "@/lib/admin/format";
import { shrinkPhoto } from "@/lib/admin/shrink-photo";

const TONE_CLASSES: Record<Tone, string> = {
  neutral: "bg-[var(--color-background-tertiary)] text-[var(--color-text-secondary)]",
  info: "bg-[rgba(37,99,235,0.1)] text-[#1D4ED8]",
  success: "bg-[rgba(21,128,61,0.1)] text-[#166534]",
  warning: "bg-[#FFF0E6] text-[#C2410C]",
  danger: "bg-[rgba(232,67,26,0.12)] text-[var(--color-danger)]",
};

export function StatusPill({ status, label, tone }: { status: string | null | undefined; label?: string; tone?: Tone }) {
  const meta = statusMeta(status);
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${TONE_CLASSES[tone ?? meta.tone]}`}>
      {label ?? meta.label}
    </span>
  );
}

export function money(value: Money, currency = "MZN") {
  return value === null || value === undefined || value === "" ? "--" : formatMoney(value, currency);
}

export function dateTime(value: string | null | undefined) {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return new Intl.DateTimeFormat("pt-PT", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="admin-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">{title}</h2>
          {description ? <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-2xl border border-dashed border-[var(--color-border)] px-4 py-5 text-center text-sm text-[var(--color-text-secondary)]">
      {children}
    </p>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="font-semibold text-[var(--color-text-primary)]">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint ? <span className="mt-1 block text-xs text-[var(--color-text-secondary)]">{hint}</span> : null}
    </label>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--color-text-secondary)]">{label}</p>
      <div className="mt-0.5 break-words text-sm text-[var(--color-text-primary)]">{children}</div>
    </div>
  );
}

export const smallButton =
  "rounded-xl border border-[var(--color-border)] px-3 py-2 text-xs font-semibold text-[var(--color-text-primary)] transition hover:bg-[var(--color-background-tertiary)] disabled:opacity-50";
export const primaryButton =
  "rounded-xl bg-[var(--color-danger)] px-3 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50";

/**
 * Pedido de escrita com Idempotency-Key estavel: repetir o mesmo pedido (segundo clique, erro de rede)
 * reutiliza a chave, por isso o backend nunca executa a operacao duas vezes.
 */
export async function billingWrite<T>(path: string, method: "POST" | "PUT", body?: FormData | Record<string, unknown>) {
  const scope = `${method} ${path}`;
  const signature = payloadSignature(body);
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const result = await adminApiFetch<T>(path, {
    method,
    headers: { "Idempotency-Key": idempotencyKeyFor(scope, signature) },
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });
  releaseIdempotencyKey(scope, signature);
  return result;
}

export type ActionField = {
  name: string;
  label: string;
  /** "datetime": data e hora locais do navegador (AAAA-MM-DDTHH:MM); quem envia converte para ISO com fuso. */
  kind?: "text" | "textarea" | "number" | "file" | "select" | "checkbox" | "datetime";
  required?: boolean;
  hint?: string;
  options?: Array<{ value: string; label: string }>;
  initial?: string;
  /** Tipos aceites no campo de ficheiro (por omissao: imagens e PDF). */
  accept?: string;
  /** Teclado sugerido nos campos de texto (ex.: "decimal" para pesos com virgula). */
  inputMode?: "text" | "decimal";
  /** Limite de caracteres nos campos de texto. */
  maxLength?: number;
  /** Unidade mostrada dentro do campo de texto (ex.: "kg"); o campo fica com letra grande. */
  unit?: string;
  autoFocus?: boolean;
  /** Vai para «Dados opcionais», fechado por omissão, para a janela mostrar só o essencial. */
  secondary?: boolean;
  /** Conteúdo logo abaixo do campo, a partir do que está escrito (ex.: o valor a cobrar). */
  after?: (value: string) => ReactNode;
  /** So mostra o campo quando a condicao e verdadeira. */
  when?: (values: Record<string, string>) => boolean;
  /** Campo próprio (ex.: tabela de escalões): recebe e devolve o valor em texto e trata das suas etiquetas. */
  render?: (value: string, onChange: (value: string) => void) => ReactNode;
};

export type ActionRequest = {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  fields?: ActionField[];
  submit: (values: Record<string, string>, files: Record<string, File | null>) => Promise<unknown>;
};

/** Dialogo unico de confirmacao para operacoes financeiras: campos, erro no proprio dialogo, sem duplo envio. */
export function ActionDialog({ request, onClose, onDone }: { request: ActionRequest | null; onClose: () => void; onDone: () => void }) {
  if (!request) return null;
  return <ActionDialogBody key={request.title + request.message} request={request} onClose={onClose} onDone={onDone} />;
}

/** Escolha de ficheiro com botão grande, pré-visualização e, no telemóvel, a câmara directamente. */
function FilePicker({ label, hint, accept, file, disabled: locked, onChange }: {
  label: string;
  hint?: string;
  accept: string;
  file: File | null;
  disabled: boolean;
  onChange: (file: File | null) => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const disabled = locked || preparing;
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  async function choose(picked: File | null) {
    setPreparing(true);
    const next = picked ? await shrinkPhoto(picked) : null;
    setPreparing(false);
    setPreview(next?.type.startsWith("image/") ? URL.createObjectURL(next) : null);
    onChange(next);
  }

  const picker = (text: string, camera: boolean, className: string) => (
    <label className={`cursor-pointer focus-within:ring-4 focus-within:ring-[rgba(232,67,26,0.2)] ${disabled ? "pointer-events-none opacity-60" : ""} ${className}`}>
      {text}
      <input
        type="file"
        aria-label={`${label}: ${text}`}
        accept={camera ? "image/*" : accept}
        capture={camera ? "environment" : undefined}
        disabled={disabled}
        className="sr-only"
        onChange={(event) => {
          const next = event.target.files?.[0];
          // Limpa o campo para se poder escolher outra vez o mesmo ficheiro; cancelar mantém o que já estava.
          event.target.value = "";
          if (next) void choose(next);
        }}
      />
    </label>
  );
  const button = "inline-flex min-h-11 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-background-secondary)] px-4 text-sm font-semibold text-[var(--color-text-primary)]";
  // A câmara só interessa em ecrãs de toque; no computador abriria a mesma janela de ficheiros.
  const camera = accept.includes("image/") ? picker("Tirar fotografia", true, `${button} [@media(pointer:fine)]:hidden`) : null;

  return (
    <div className="text-sm" role="group" aria-label={label}>
      <p className="font-semibold text-[var(--color-text-primary)]">{label}</p>
      <div
        className="mt-1.5 rounded-2xl border-2 border-dashed border-[var(--color-border)] bg-[var(--color-background-tertiary)] p-3"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const next = event.dataTransfer.files?.[0];
          if (next && !disabled) void choose(next);
        }}
      >
        {file ? (
          <div className="flex items-center gap-3">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- pré-visualização local, ainda por enviar
              <img src={preview} alt="Pré-visualização" className="h-20 w-20 shrink-0 rounded-xl object-cover" />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-[var(--color-text-primary)]">{file.name}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {camera}
                {picker("Trocar", false, button)}
                <button type="button" className={button} disabled={disabled} onClick={() => void choose(null)}>Remover</button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {camera}
            {picker("Escolher ficheiro", false, button)}
            <span className="hidden text-[var(--color-text-secondary)] [@media(pointer:fine)]:inline">ou arraste para aqui</span>
            {preparing ? <span role="status">A preparar a fotografia…</span> : null}
          </div>
        )}
      </div>
      {hint ? <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{hint}</p> : null}
    </div>
  );
}

function ActionDialogBody({ request, onClose, onDone }: { request: ActionRequest; onClose: () => void; onDone: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries((request.fields ?? []).map((field) => [field.name, field.initial ?? ""]))
  );
  const [files, setFiles] = useState<Record<string, File | null>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const visible = (request.fields ?? []).filter((field) => !field.when || field.when(values));
  const secondary = visible.filter((field) => field.secondary);

  // O erro refere-se ao que lá estava: desaparece assim que se muda um campo.
  function setValue(name: string, value: string) {
    setError("");
    setValues((current) => ({ ...current, [name]: value }));
  }

  async function confirm() {
    if (pending) return;
    const missing = visible.find((field) =>
      field.required && (field.kind === "file" ? !files[field.name] : !(values[field.name] ?? "").trim())
    );
    if (missing) {
      setError(`Preencha o campo "${missing.label}".`);
      return;
    }
    setPending(true);
    setError("");
    try {
      await request.submit(values, files);
      onDone();
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : "Não foi possível concluir a operação.");
    } finally {
      setPending(false);
    }
  }

  const renderField = (field: ActionField) => field.render ? (
    <div key={field.name}>
      {field.render(values[field.name] ?? "", (value) => setValue(field.name, value))}
    </div>
  ) : field.kind === "file" ? (
    <FilePicker
      key={field.name}
      label={field.required ? `${field.label} *` : field.label}
      hint={field.hint}
      accept={field.accept ?? "image/*,application/pdf"}
      file={files[field.name] ?? null}
      disabled={pending}
      onChange={(file) => {
        setError("");
        setFiles((current) => ({ ...current, [field.name]: file }));
      }}
    />
  ) : (
    <Field key={field.name} label={field.required ? `${field.label} *` : field.label} hint={field.hint}>
      {field.kind === "textarea" ? (
        <textarea
          className="admin-input min-h-[88px] w-full"
          value={values[field.name] ?? ""}
          onChange={(event) => setValue(field.name, event.target.value)}
        />
      ) : field.kind === "select" ? (
        <select
          className="admin-input w-full"
          value={values[field.name] ?? ""}
          onChange={(event) => setValue(field.name, event.target.value)}
        >
          <option value="">Escolher…</option>
          {(field.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      ) : field.kind === "datetime" ? (
        <input
          type="datetime-local"
          className="admin-input w-full"
          value={values[field.name] ?? ""}
          onChange={(event) => setValue(field.name, event.target.value)}
        />
      ) : field.kind === "checkbox" ? (
        <input
          type="checkbox"
          className="h-4 w-4"
          checked={values[field.name] === "true"}
          onChange={(event) => setValue(field.name, event.target.checked ? "true" : "")}
        />
      ) : (
        <div className="relative">
          <input
            type={field.kind === "number" ? "number" : "text"}
            inputMode={field.kind === "number" ? "decimal" : field.inputMode}
            maxLength={field.kind === "number" ? undefined : field.maxLength}
            step={field.kind === "number" ? "0.01" : undefined}
            min={field.kind === "number" ? "0" : undefined}
            className={`admin-input w-full ${field.unit ? "pr-14! text-2xl! font-bold!" : ""}`}
            autoFocus={field.autoFocus}
            autoComplete={field.unit ? "off" : undefined}
            disabled={pending}
            value={values[field.name] ?? ""}
            onChange={(event) => setValue(field.name, event.target.value)}
          />
          {field.unit ? (
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-lg font-semibold text-[var(--color-text-secondary)]">
              {field.unit}
            </span>
          ) : null}
        </div>
      )}
    </Field>
  );

  return (
    <AdminConfirmDialog
      open
      title={request.title}
      message={request.message}
      confirmLabel={request.confirmLabel}
      danger={request.danger}
      pending={pending}
      form={visible.length > 0}
      onConfirm={confirm}
      onCancel={() => (pending ? undefined : onClose())}
    >
      <div className="space-y-3">
        {visible.filter((field) => !field.secondary).map((field) => (
          <div key={field.name} className="space-y-3">
            {renderField(field)}
            {field.after?.(values[field.name] ?? "")}
          </div>
        ))}
        {secondary.length ? (
          <details className="rounded-2xl border border-[var(--color-border)] px-4">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-[var(--color-text-primary)]">
              Dados opcionais ({secondary.map((field) => field.label.toLowerCase()).join(", ")})
              <span aria-hidden="true" className="ml-auto pl-3">▾</span>
            </summary>
            <div className="space-y-3 pb-4">{secondary.map(renderField)}</div>
          </details>
        ) : null}
        {/* Numa janela comprida o erro podia ficar fora da vista, por baixo dos campos. */}
        <div key={error} ref={(node) => { if (node && error) node.scrollIntoView({ block: "nearest" }); }}>
          <ActionError message={error} />
        </div>
      </div>
    </AdminConfirmDialog>
  );
}
