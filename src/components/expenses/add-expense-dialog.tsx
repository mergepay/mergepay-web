"use client";

import { CurrencyTicker } from "@/components/CurrencyTicker";

import { useEffect, useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ReceiptUploader } from "@/components/ui/receipt-uploader";
import { Input, Label, Select, Textarea, FieldError } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { useCreateExpense } from "@/lib/queries";
import { api } from "@/lib/api";
import { handleApiError } from "@/lib/errorHandler";
import { SETTLEMENT_ASSETS, SETTLEMENT_MEMO_PREFIX } from "@/lib/constants";
import { AssetSelector } from "@/components/expenses/AssetSelector";
import { ExpenseSplitPreview } from "@/components/expenses/ExpenseSplitPreview";
import { ParticipantPicker } from "@/components/expenses/ParticipantPicker";
import { SplitCalculator, type SplitCalculatorChange } from "@/components/expenses/SplitCalculator";
import type { CreateExpenseRequest, GroupMember, SplitType, ExpenseShareInput } from "@/lib/types";
import {
  AMOUNT_DECIMAL_PLACES,
  MAX_TITLE_LENGTH,
  PERCENT_DECIMAL_PLACES,
  amountFieldError,
  formatAmountUnits,
  formatDecimalUnits,
  isBlockedDecimalKey,
  isTypableAmount,
  parseDecimalUnits,
  splitEqualUnits,
} from "@/lib/expenseValidation";
import { formatAmountInput } from "@/lib/amountInput";
import { amountSanitizeMessage, getAssetDecimalPlaces, sanitizePastedAmount } from "@/lib/amountSanitize";
import {
  createExpenseFormSchema,
  type ExpenseFormValues,
} from "@/lib/validations/expense";
import { expenseCreationSchema } from "@/lib/validation";
import { MAX_DECIMAL_PLACES, parseExactAmount } from "@/lib/money";
import { useWalletDisconnected } from "@/lib/wallet-store";
import { convertCurrency, currencyRate, rateDeviationPercent, SUPPORTED_FIAT_CURRENCIES, type SupportedFiatCurrency } from "@/lib/currency";
import { useLocalStorageDraft } from "@/lib/useLocalStorageDraft";
import { parseExpenseDeepLink } from "@/lib/deepLink";
import { useOfflineStore } from "@/lib/store/offlineStore";
import { useAssetStore, isActiveAsset, type ActiveAsset } from "@/lib/asset-store";
import { createIdempotencyKey } from "@/lib/submission";

const SUPPORTED_ASSET_CODES = SETTLEMENT_ASSETS.map((a) => a.code);

/**
 * Map the persisted preference onto an asset this dialog can actually submit.
 * Unknown or corrupt codes collapse to XLM, matching the store's own fallback.
 */
function supportedAssetKey(asset: ActiveAsset): string {
  return isActiveAsset(asset) && SUPPORTED_ASSET_CODES.includes(asset.code)
    ? asset.code
    : SUPPORTED_ASSET_CODES[0];
}

export function AddExpenseDialog({
  open,
  onClose,
  groupId,
  members,
  currentUserId,
}: {
  open: boolean;
  onClose: () => void;
  groupId: string;
  members: GroupMember[];
  currentUserId: string;
}) {
  const expenseFormSchema = useMemo(
    () => createExpenseFormSchema({ memberIds: members.map((m) => m.userId), supportedAssets: SETTLEMENT_ASSETS }),
    [members]
  );
  const form = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseFormSchema),
    mode: "onChange",
    defaultValues: {
      title: "",
      amount: "",
      assetCode: "XLM",
      payerUserId: currentUserId,
      splitType: "equal",
      shares: members.map((m) => ({ userId: m.userId, weight: 1 })),
      memo: "",
    },
  });
  const create = useCreateExpense();
  const activeAsset = useAssetStore((s) => s.activeAsset);
  const setActiveAsset = useAssetStore((s) => s.setActiveAsset);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [amountNotice, setAmountNotice] = useState<string | null>(null);
  const [fiatCurrency, setFiatCurrency] = useState<SupportedFiatCurrency>("USD");
  const [fiatAmount, setFiatAmount] = useState("");
  const [rateOverride, setRateOverride] = useState("");
  const [assetKey, setAssetKey] = useState(() => supportedAssetKey(activeAsset));
  const [payerUserId, setPayerUserId] = useState(currentUserId);
  const [splitType, setSplitType] = useState<SplitType>("equal");
  const [memo, setMemo] = useState("");
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [shares, setShares] = useState<ExpenseShareInput[]>(() => members.map((m) => ({ userId: m.userId, amount: "0" })));
  const [customShares, setCustomShares] = useState<Record<string, string>>({});
  const [percentages, setPercentages] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [step, setStep] = useState<"details" | "split">("details");
  const offline = useOfflineStore((s) => s.offline);
  const isDisconnected = useWalletDisconnected();
  const draftKey = `mergepay_expense_draft_${groupId}`;
  const { draft, saveDraft, clearDraft } = useLocalStorageDraft<any>(draftKey);

  useEffect(() => {
    if (draft && !title && !amount) {
      if (draft.title) setTitle(draft.title);
      if (draft.amount) setAmount(draft.amount);
      if (draft.assetCode) setAssetKey(draft.assetCode);
      if (draft.payerUserId) setPayerUserId(draft.payerUserId);
      if (draft.splitType) setSplitType(draft.splitType);
      if (draft.memo) setMemo(draft.memo);
    }
  }, [draft]);

  useEffect(() => {
    saveDraft({ title, amount, assetCode: assetKey, payerUserId, splitType, memo });
  }, [title, amount, assetKey, payerUserId, splitType, memo, saveDraft]);

  const totalAmount = parseFloat(amount) || 0;
  const assetDecimals = getAssetDecimalPlaces(assetKey);

  function handleAmountChange(val: string) {
    const sanitized = sanitizePastedAmount(val);
    const formatted = formatAmountInput(sanitized, assetDecimals);
    setAmount(formatted);
    const msg = amountSanitizeMessage(val, formatted, assetDecimals);
    setAmountNotice(msg);
  }

  const calculatedShares = useMemo(() => {
    if (splitType === "equal") {
      const count = members.length;
      const each = count > 0 ? totalAmount / count : 0;
      return members.map((m) => ({ userId: m.userId, amount: each.toFixed(assetDecimals) }));
    }
    return shares;
  }, [splitType, totalAmount, members, shares, assetDecimals]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (totalAmount <= 0) {
      toast.error("Amount must be greater than zero");
      return;
    }
    setIsSubmitting(true);
    try {
      const idempotencyKey = createIdempotencyKey();
      await create.mutateAsync({
        groupId,
        title: title || "Untitled Expense",
        amount: totalAmount,
        assetCode: assetKey,
        paidBy: payerUserId,
        splitBetween: members.map((m) => m.userId),
        memo: memo ? `${SETTLEMENT_MEMO_PREFIX}${memo}` : undefined,
      }, {
        onSuccess: () => {
          clearDraft();
          onClose();
        }
      });
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add Expense"
      description="Create a new shared expense for the group."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <Label>Title</Label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Dinner, Groceries..." />
        </div>
        <div>
          <Label>Amount</Label>
          <Input value={amount} onChange={(e) => handleAmountChange(e.target.value)} placeholder="0.00" />
        </div>
        <div className="flex justify-end gap-2 pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={isSubmitting}>Save Expense</Button>
        </div>
      </form>
    </Dialog>
  );
}

function _unusedExpenseSchemaBackup() {
  const expenseFormSchema = useMemo(
    () => createExpenseFormSchema({ memberIds: members.map((m) => m.userId), supportedAssets: SETTLEMENT_ASSETS }),
    [members]
  );
  const form = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseFormSchema),
    mode: "onChange",
    defaultValues: {
      title: "",
      amount: "",
      assetCode: "XLM",
      payerUserId: currentUserId,
      splitType: "equal",
      shares: members.map((m) => ({ userId: m.userId, weight: 1 })),
      memo: "",
    },
  });
  const create = useCreateExpense(groupId);
  const activeAsset = useAssetStore((s) => s.activeAsset);
  const setActiveAsset = useAssetStore((s) => s.setActiveAsset);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  // Transient notice when a keystroke or paste was refused or cleaned up (#897).
  const [amountNotice, setAmountNotice] = useState<string | null>(null);
  const [fiatCurrency, setFiatCurrency] = useState<SupportedFiatCurrency>("USD");
  const [fiatAmount, setFiatAmount] = useState("");
  const [rateOverride, setRateOverride] = useState("");
  // Seed from the persisted preference (#486) so a USDC choice made anywhere in
  // the app — or in a previous session — is what this dialog opens on.
  const [assetKey, setAssetKey] = useState(() => supportedAssetKey(activeAsset));
  const [payerUserId, setPayerUserId] = useState(currentUserId);
  const [splitType, setSplitType] = useState<SplitType>("equal");
  const [participants, setParticipants] = useState<string[]>(() => members.map((m) => m.userId));
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [percent, setPercent] = useState<Record<string, string>>({});
  // Bumped when a draft is restored so the calculator remounts with its values.
  const [calculatorKey, setCalculatorKey] = useState(0);
  const [memo, setMemo] = useState("");
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submissionCooldown, setSubmissionCooldown] = useState(false);
  const submissionLock = useRef(false);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    };
  }, []);

  const { draft, isRestored, saveDraft, clearDraft, acknowledgeRestored } = useLocalStorageDraft(groupId);

  useEffect(() => {
    if (draft && isRestored) {
      if (draft.title) setTitle(draft.title);
      if (draft.description) setDescription(draft.description);
      if (draft.amount) setAmount(draft.amount);
      if (draft.fiatCurrency) setFiatCurrency(draft.fiatCurrency as SupportedFiatCurrency);
      if (draft.fiatAmount) setFiatAmount(draft.fiatAmount);
      if (draft.rateOverride) setRateOverride(draft.rateOverride);
      if (draft.assetKey) setAssetKey(draft.assetKey);
      if (draft.payerUserId) setPayerUserId(draft.payerUserId);
      if (draft.splitType) setSplitType(draft.splitType as SplitType);
      if (draft.participants?.length) setParticipants(draft.participants);
      if (draft.custom) setCustom(draft.custom);
      if (draft.percent) setPercent(draft.percent);
      if (draft.memo) setMemo(draft.memo);
      setCalculatorKey((k) => k + 1);
    }
  }, [draft, isRestored]);

  // The dialog mounts with the page, before the group's members have loaded, so
  // `participants` starts empty on a cold load and every expense is then
  // rejected as "select at least one participant". Adopt the roster as soon as
  // it arrives. Both guards matter: returning the current array keeps a
  // draft-restored selection from being overwritten, and ignoring an empty
  // roster keeps this from looping — the group page passes a fresh `?? []`
  // array on every render while the query is pending, and a fresh array is a
  // state change.
  useEffect(() => {
    if (members.length === 0) return;
    setParticipants((current) =>
      current.length === 0 ? members.map((m) => m.userId) : current
    );
  }, [members]);

  useEffect(() => {
    if (title || amount || description || memo) {
      saveDraft({
        title,
        description,
        amount,
        fiatCurrency,
        fiatAmount,
        rateOverride,
        assetKey,
        payerUserId,
        splitType,
        participants,
        custom,
        percent,
        memo,
      });
    }
  }, [title, description, amount, fiatCurrency, fiatAmount, rateOverride, assetKey, payerUserId, splitType, participants, custom, percent, memo, saveDraft]);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [showErrors, setShowErrors] = useState(false);

  // The dialog mounts as soon as the group page opens, which is usually before
  // the group's members have loaded — so `participants` starts empty and never
  // picks up the list. Adopt members as they arrive while nothing is selected
  // yet, and drop anyone who has left the group; a deliberate selection is left
  // alone. Without this, a cold visit to a group offers no participants and the
  // expense cannot be created at all.
  useEffect(() => {
    const memberIdsNow = members.map((m) => m.userId);
    setParticipants((current) => {
      if (current.length === 0) return memberIdsNow;
      const known = new Set(memberIdsNow);
      const stillMembers = current.filter((id) => known.has(id));
      if (stillMembers.length === current.length) return current;
      return stillMembers.length > 0 ? stillMembers : memberIdsNow;
    });
  }, [members]);

  const walletDisconnected = useWalletDisconnected();
  // The offline store is the single source of truth for connectivity (the
  // network listeners in AppShell keep it current), so the form and the sync
  // runner agree on whether it is safe to post.
  const isOnline = useOfflineStore((s) => s.isOnline);
  const isOffline = !isOnline;
  // Offline no longer blocks recording an expense — it queues the draft. A
  // connected wallet is still required because the request needs the session.
  const submitBlocked = walletDisconnected || submissionCooldown;

  /**
   * Update the local field and the persisted preference together, so the
   * currency toggle stays put across dialogs and page reloads (#486).
   */
  function selectAssetKey(key: string) {
    setAssetKey(key);
    const assetDef = SETTLEMENT_ASSETS.find((a) => a.code === key);
    if (!assetDef) return;
    setActiveAsset({ code: assetDef.code, issuer: assetDef.issuer });
  }

  const asset = useMemo(
    () => SETTLEMENT_ASSETS.find((a) => a.code === assetKey) ?? SETTLEMENT_ASSETS[0],
    [assetKey]
  );
  const amountDecimalPlaces = getAssetDecimalPlaces(asset.code);

  const memberIds = useMemo(() => members.map((m) => m.userId), [members]);

  // The auth store can finish hydrating after the dialog has mounted. Keep the
  // default payer aligned with that session once the user is in this group.
  useEffect(() => {
    if (currentUserId && memberIds.includes(currentUserId)) {
      setPayerUserId(currentUserId);
    }
  }, [currentUserId, memberIds]);

  const calculatorParticipants = useMemo(
    () =>
      participants.map((id) => ({
        userId: id,
        displayName: members.find((m) => m.userId === id)?.user.displayName ?? id,
      })),
    [participants, members]
  );

  const calculatorInitialValues = useMemo(
    () =>
      Object.fromEntries(
        participants.map((id) => [id, { amount: custom[id], percent: percent[id] }])
      ),
    // Only read when the calculator (re)mounts, i.e. when `calculatorKey` changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calculatorKey]
  );

  function handleSplitChange(change: SplitCalculatorChange) {
    setSplitType(change.mode);
    if (change.mode === "custom") {
      setCustom(Object.fromEntries(change.shares.map((s) => [s.userId, s.amount ?? ""])));
    } else if (change.mode === "percentage") {
      setPercent(Object.fromEntries(change.shares.map((s) => [s.userId, String(s.percent ?? "")])));
    }
  }

  const sharesPayload = useMemo((): ExpenseShareInput[] => {
    if (splitType === "equal") {
      return participants.map((userId) => ({ userId }));
    }
    if (splitType === "custom") {
      return participants.map((userId) => ({
        userId,
        amount: custom[userId] || "0",
      }));
    }
    return participants.map((userId) => ({
      userId,
      percent: Number(percent[userId] || 0),
    }));
  }, [splitType, participants, custom, percent]);

  const formSchema = useMemo(
    () => createExpenseFormSchema({ memberIds, supportedAssets: SETTLEMENT_ASSETS }),
    [memberIds]
  );

  const formValues = useMemo<ExpenseFormValues>(
    () => ({
      title,
      description: description || undefined,
      amount,
      // Keep the selected symbol itself in validation. Falling back to XLM
      // for display must never turn an invalid restored value into a valid
      // payload by accident.
      assetCode: assetKey,
      assetIssuer: asset.issuer,
      splitType,
      shares: sharesPayload,
      payerUserId,
      memo: memo || undefined,
      receiptUrl,
    }),
    [title, description, amount, assetKey, asset.issuer, splitType, sharesPayload, payerUserId, memo, receiptUrl]
  );

  const {
    register,
    handleSubmit: handleValidatedSubmit,
    reset: resetValidatedForm,
    formState: { isSubmitting: isValidatingOrSubmitting },
  } = useForm<ExpenseFormValues>({
    resolver: zodResolver(formSchema),
    mode: "onChange",
    reValidateMode: "onChange",
    defaultValues: formValues,
  });

  // Most fields keep their existing local state because it also feeds draft
  // persistence and the split preview. Mirror that exact model into RHF so its
  // resolver validates the current snapshot on submit.
  useEffect(() => {
    resetValidatedForm(formValues);
  }, [formValues, resetValidatedForm]);

  const pending = create.isPending || submitting || isValidatingOrSubmitting;

  /** The amount in stroops, or null while it is empty/invalid. */
  const amountUnits = useMemo(() => {
    const parsed = parseDecimalUnits(amount, AMOUNT_DECIMAL_PLACES);
    return typeof parsed === "bigint" && parsed > 0n ? parsed : null;
  }, [amount]);
  const marketRate = currencyRate(fiatCurrency);
  // The converter previews an amount, so it holds both of its fields to the
  // same rules the amount field does. An unusable manual rate falls back to the
  // market rate rather than pushing NaN through the preview, and an unusable
  // local amount produces no preview at all — `Number()` would otherwise accept
  // exponent notation and negatives that no Stellar payment can carry.
  const fiatError = amountFieldError(fiatAmount);
  const rateError = amountFieldError(rateOverride);
  const hasRateOverride = rateOverride.trim() !== "" && !rateError;
  const effectiveRate = hasRateOverride ? Number(rateOverride) : marketRate;
  const convertedAmount = fiatError ? null : convertCurrency(fiatAmount, fiatCurrency, effectiveRate);
  // A converted zero has nowhere to go: applying it would only move the
  // invalid value into the amount field.
  const canApply = convertedAmount !== null && Number(convertedAmount) > 0;
  const rateWarning =
    hasRateOverride && rateDeviationPercent(effectiveRate, marketRate) > 10;

  const validationResult = useMemo(() => {
    return formSchema.safeParse(formValues);
  }, [formSchema, formValues]);

  /**
   * True only when the Zod schema accepts the current form values.
   * Used to disable the submit button while any validation error exists,
   * alongside the wallet-disconnected and submitting guards.
   */
  const isFormValid = validationResult.success;

  const fieldErrors = useMemo(() => {
    if (validationResult.success) return {};
    const map: Record<string, string> = {};
    for (const issue of validationResult.error.issues) {
      const key = issue.path[0]?.toString() || "form";
      if (!map[key]) {
        map[key] = issue.message;
      }
    }
    return map;
  }, [validationResult]);

  function getError(field: string): string | undefined {
    if (!showErrors && !touched[field]) return undefined;
    return fieldErrors[field];
  }

  function markTouched(field: string) {
    setTouched((prev) => ({ ...prev, [field]: true }));
  }

  const assetError = getError("assetCode") ?? getError("assetIssuer");

  function handleInvalidSubmit() {
    setShowErrors(true);
    setSubmitError(null);
    toast.error("Please fix the errors before submitting");
  }

  async function handleValidSubmit(values: ExpenseFormValues) {
    setShowErrors(true);
    setSubmitError(null);
    if (submitBlocked || create.isPending || submissionLock.current) return;

    submissionLock.current = true;
    setSubmitting(true);
    setSubmissionCooldown(true);
    try {
      // Final runtime gate on the exact payload about to be dispatched (#315):
      // this keeps the API contract check as a second boundary after the form
      // resolver and before the network request.
      const payload = expenseCreationSchema.safeParse(values);
      if (!payload.success) {
        const message = payload.error.issues[0]?.message ?? "Please fix the errors before submitting";
        setSubmitError(message);
        toast.error(message);
        return;
      }

      // Offline: persist the draft in the queue; the sync runner posts it (with
      // its idempotency key) the moment the connection returns.
      if (isOffline) {
        useOfflineStore.getState().enqueue(groupId, payload.data);
        clearDraft();
        reset();
        toast.success("Saved offline — this expense will sync when you're back online");
        onClose();
        return;
      }

      await create.mutateAsync({
        ...payload.data,
        // Makes the bounded retries in `useCreateExpense` (and a manual retry
        // after a timeout) safe: the server deduplicates them into one row.
        idempotencyKey: createIdempotencyKey(),
      });
      clearDraft();
      // Success toast is fired by the useCreateExpense hook's onSuccess handler.
      onClose();
    } catch (err) {
      // The hook's onError already toasted; extract the message silently so
      // we can render it inline without showing a second toast.
      const msg = handleApiError(err, "Could not create expense", { silent: true });
      setSubmitError(msg);
    } finally {
      setSubmitting(false);
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
      cooldownTimer.current = setTimeout(() => {
        submissionLock.current = false;
        setSubmissionCooldown(false);
        cooldownTimer.current = null;
      }, 3000);
    }
  }

  function reset() {
    setTitle("");
    setDescription("");
    setAmount("");
    setFiatCurrency("USD");
    setFiatAmount("");
    setRateOverride("");
    setSplitType("equal");
    setCustom({});
    setPercent({});
    setMemo("");
    setReceiptUrl(null);
    setParticipants(members.map((m) => m.userId));
    setTouched({});
    setShowErrors(false);
    resetValidatedForm({
      title: "",
      description: undefined,
      amount: "",
      assetCode: assetKey,
      assetIssuer: asset.issuer,
      splitType: "equal",
      shares: members.map((member) => ({ userId: member.userId })),
      payerUserId,
      memo: undefined,
      receiptUrl: null,
    });
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        <div className="flex items-center justify-between w-full pr-6">
          <span>Add Expense</span>
          {(title || amount || description || memo) && (
            <span className="text-xs font-mono bg-butter text-ink px-2 py-0.5 rounded-full border border-ink shadow-brutal-xs">
              Draft saved
            </span>
          )}
        </div>
      }
      description="Create a new shared expense for this group."
      dismissible={!pending}
    >
      <form onSubmit={handleValidatedSubmit(handleValidSubmit, handleInvalidSubmit)} className="space-y-4">
        {isRestored && (
          <div className="flex items-center justify-between rounded-xl border-3 border-ink bg-butter p-3 text-sm font-bold text-ink shadow-brutal-sm">
            <span>Restored draft from previous session</span>
            <Button
              type="button"
              variant="ghost"
              className="h-auto p-1 text-xs underline"
              onClick={acknowledgeRestored}
            >
              Dismiss
            </Button>
          </div>
        )}
        {submitError && (
          <div className="rounded-xl border-3 border-ink bg-flamingo-pale p-3 text-sm font-bold text-ink shadow-brutal-sm">
            {submitError}
          </div>
        )}

        <div>
          <Label htmlFor="expense-title">Title</Label>
          <input type="hidden" {...register("payerUserId")} />
          <input type="hidden" {...register("assetCode")} />
          <Input
            id="expense-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => markTouched("title")}
            placeholder="e.g. Dinner at Terra Kulture"
            aria-invalid={getError("title") ? true : undefined}
            aria-describedby={getError("title") ? "expense-title-error" : undefined}
            className={getError("title") ? "border-3 border-ink bg-flamingo-pale text-ink" : undefined}
          />
          {getError("title") && (
            <p id="expense-title-error" className="mt-1 rounded-lg border-2 border-ink bg-flamingo-pale p-2 text-xs font-bold text-ink shadow-brutal-sm" role="alert">
              {getError("title")}
            </p>
          )}
        </div>
        <div>
          <Label htmlFor="expense-description">Description (optional)</Label>
          <Textarea
            id="expense-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => markTouched("description")}
            maxLength={500}
            rows={3}
            placeholder="Add details about this expense"
            aria-invalid={getError("description") ? true : undefined}
            aria-describedby={getError("description")
              ? "expense-description-error"
              : "expense-description-hint"}
            className={getError("description") ? "border-3 border-ink bg-flamingo-pale text-ink" : undefined}
          />
          {getError("description") && (
            <p id="expense-description-error" className="mt-1 rounded-lg border-2 border-ink bg-flamingo-pale p-2 text-xs font-bold text-ink shadow-brutal-sm" role="alert">
              {getError("description")}
            </p>
          )}
          <p id="expense-description-hint" className="mt-1 text-xs text-ink/60">
            Optional details, up to 500 characters.
          </p>
        </div>
        <div className="rounded-xl border-2 border-ink bg-butter p-3 shadow-brutal-sm">
          <p className="font-display text-xs font-bold uppercase tracking-wide">Currency converter</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className="min-w-0">
              <Input
                aria-label="Foreign currency amount"
                inputMode="decimal"
                autoComplete="off"
                value={fiatAmount}
                onChange={(e) => {
                  if (isTypableAmount(e.target.value)) setFiatAmount(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (isBlockedDecimalKey(e.key)) e.preventDefault();
                }}
                placeholder="Local amount"
                aria-invalid={fiatError ? true : undefined}
                aria-describedby={fiatError ? "fiat-amount-error" : undefined}
                className={fiatError ? "border-flamingo" : undefined}
              />
              {fiatError && (
                <p id="fiat-amount-error" className="mt-1 text-xs font-bold text-flamingo-dark" role="alert">
                  {fiatError}
                </p>
              )}
            </div>
            <Select aria-label="Foreign currency" value={fiatCurrency} onChange={(e) => setFiatCurrency(e.target.value as SupportedFiatCurrency)}>
              {SUPPORTED_FIAT_CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
            </Select>
          </div>
          <div className="mt-2 flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <Input
                aria-label="Manual conversion rate"
                inputMode="decimal"
                autoComplete="off"
                value={rateOverride}
                onChange={(e) => {
                  if (isTypableAmount(e.target.value)) setRateOverride(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (isBlockedDecimalKey(e.key)) e.preventDefault();
                }}
                placeholder={`Rate (${marketRate})`}
                aria-invalid={rateError ? true : undefined}
                aria-describedby={rateError ? "conversion-rate-error" : undefined}
                className={rateError ? "border-flamingo" : undefined}
              />
              {rateError && (
                <p id="conversion-rate-error" className="mt-1 text-xs font-bold text-flamingo-dark" role="alert">
                  {rateError}
                </p>
              )}
            </div>
            <Button type="button" variant="secondary" disabled={!canApply} onClick={() => convertedAmount && setAmount(convertedAmount)}>Apply</Button>
          </div>
          <p className="mt-2 text-xs" aria-live="polite">{convertedAmount ? `${fiatAmount || "0"} ${fiatCurrency} ≈ ${convertedAmount} ${assetKey} (rate ${effectiveRate})` : "Enter an amount to preview the conversion."}</p>
          {rateWarning && <p className="mt-1 text-xs font-bold text-flamingo" role="alert">Manual rate differs from the indicative rate by more than 10%.</p>}
        </div>
        <div>
          <Label htmlFor="expense-amount">Amount</Label>
          <Input
            id="expense-amount"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => {
              if (isTypableAmount(e.target.value, amountDecimalPlaces)) {
                setAmount(e.target.value);
                setAmountNotice(null);
              } else {
                // Refuse rather than repair a typed value, but say why.
                const tooPrecise = /^\d*\.\d+$/.test(e.target.value);
                setAmountNotice(
                  amountSanitizeMessage(tooPrecise ? "too_precise" : "not_a_number", amountDecimalPlaces)
                );
              }
            }}
            onPaste={(e) => {
              const text = e.clipboardData?.getData("text") ?? "";
              const input = e.currentTarget;
              const start = input.selectionStart ?? amount.length;
              const end = input.selectionEnd ?? amount.length;
              // Only a paste that replaces the whole value is sanitised; a
              // paste into the middle of a number goes through onChange.
              if (start !== 0 || end !== amount.length) return;
              e.preventDefault();
              const result = sanitizePastedAmount(text, amountDecimalPlaces);
              if (result.ok) {
                setAmount(result.value);
                setAmountNotice(
                  result.value !== text.trim() ? `Pasted value cleaned up to ${result.value}.` : null
                );
              } else {
                setAmountNotice(result.message);
              }
            }}
            onKeyDown={(e) => {
              if (isBlockedDecimalKey(e.key)) {
                e.preventDefault();
                setAmountNotice(
                  e.key === "-" ? amountSanitizeMessage("negative") : amountSanitizeMessage("not_a_number")
                );
              }
            }}
            onBlur={() => {
              // Settle a half-typed entry ("5.", ".5", "007") so the value that
              // is validated and submitted is the one on screen.
              setAmount((current) => formatAmountInput(current));
              markTouched("amount");
            }}
            placeholder="0.00"
            aria-invalid={getError("amount") ? true : undefined}
            aria-describedby={getError("amount") ? "expense-amount-error" : undefined}
            className={getError("amount") ? "border-3 border-ink bg-flamingo-pale text-ink" : undefined}
          />
          {getError("amount") && (
            <p id="expense-amount-error" className="mt-1 rounded-lg border-2 border-ink bg-flamingo-pale p-2 text-xs font-bold text-ink shadow-brutal-sm" role="alert">
              {getError("amount")}
            </p>
          )}
          {amountNotice && !getError("amount") && (
            <p id="expense-amount-notice" className="mt-1 text-xs text-ink/70 font-body" aria-live="polite">
              {amountNotice}
            </p>
          )}
        </div>

        {/* Optional on-chain reconciliation tag. Validated on blur so the
            user isn't scolded while still typing, but the format is enforced
            before submit — a malformed memo produces a payment the backend
            cannot attribute. */}
        <div>
          <Label htmlFor="expense-memo">Memo (optional)</Label>
          <Input
            id="expense-memo"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            onBlur={() => markTouched("memo")}
            placeholder={`${SETTLEMENT_MEMO_PREFIX}dinner-1a2b`}
            aria-describedby="expense-memo-hint"
            aria-invalid={getError("memo") ? true : undefined}
            className={getError("memo") ? "border-3 border-ink bg-flamingo-pale text-ink" : undefined}
          />
          {getError("memo") && (
            <p id="expense-memo-hint" className="mt-1 rounded-lg border-2 border-ink bg-flamingo-pale p-2 text-xs font-bold text-ink shadow-brutal-sm" role="alert">
              {getError("memo")}
            </p>
          )}
          {!getError("memo") && (
            <p id="expense-memo-hint" className="mt-1 text-xs text-ink/60">
              Reconciliation tag recorded on-chain. Format: {SETTLEMENT_MEMO_PREFIX} followed by letters,
              numbers, hyphens, or underscores (28 bytes max).
            </p>
          )}
        </div>

        <div>
          <Label htmlFor="expense-asset">Asset</Label>
          <Select
            id="expense-asset"
            value={assetKey}
            onChange={(e) => selectAssetKey(e.target.value)}
            onBlur={() => markTouched("assetCode")}
            aria-invalid={assetError ? true : undefined}
            aria-describedby={assetError ? "expense-asset-error" : undefined}
            className={assetError ? "border-3 border-ink bg-flamingo-pale text-ink" : undefined}
          >
            {SUPPORTED_ASSET_CODES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </Select>
          {assetError && (
            <p id="expense-asset-error" className="mt-1 rounded-lg border-2 border-ink bg-flamingo-pale p-2 text-xs font-bold text-ink shadow-brutal-sm" role="alert">
              {assetError}
            </p>
          )}
        </div>

        <ParticipantPicker members={members} selected={participants} onChange={setParticipants} />

        <SplitCalculator
          key={calculatorKey}
          totalAmount={amount}
          assetCode={asset.code}
          participants={calculatorParticipants}
          initialMode={splitType}
          initialValues={calculatorInitialValues}
          showAllErrors={showErrors}
          onChange={handleSplitChange}
        />

        {getError("shares") && (
          <p id="expense-shares-error" className="mt-1 rounded-lg border-2 border-ink bg-flamingo-pale p-2 text-xs font-bold text-ink shadow-brutal-sm" role="alert">
            {getError("shares")}
          </p>
        )}

        <CurrencyTicker assetCode={asset.code} amount={amount || undefined} />

        <ExpenseSplitPreview
          amount={amount}
          assetCode={asset.code}
          splitType={splitType}
          participants={participants.map((id) => {
            const member = members.find((m) => m.userId === id);
            return {
              userId: id,
              displayName: member?.user.displayName ?? id,
              avatarUrl: member?.user.avatarUrl ?? null,
            };
          })}
          shares={sharesPayload}
        />

        <div className="flex justify-end gap-2 pt-4">
          <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" loading={pending} disabled={submitBlocked || !isFormValid || pending} data-testid="add-expense-confirm">
            {pending ? (isOffline ? "Saving..." : "Submitting...") : isOffline ? "Save offline" : "Add Expense"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
