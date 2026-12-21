"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Label, FieldHint } from "@/components/ui/input";
import { useCreateGroup } from "@/lib/queries";
import { handleApiError } from "@/lib/errorHandler";
import { createGroupFormSchema, type CreateGroupFormValues } from "@/lib/validators";

export function CreateGroupDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const create = useCreateGroup();
  // React Hook Form owns the field state; the shared Zod schema (#339) is the
  // single source of the rules, wired through `zodResolver` (#1030). Fields
  // validate when the user leaves them, then re-validate as they type.
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateGroupFormValues>({
    resolver: zodResolver(createGroupFormSchema),
    mode: "onBlur",
    reValidateMode: "onChange",
    defaultValues: { name: "", description: "" },
  });
  // Connectivity belongs in an effect: `navigator.onLine` read during render
  // diverges from the SSR HTML (Node ≥21 exposes a global `navigator` whose
  // `onLine` is undefined) and breaks React hydration.
  const [isOffline, setIsOffline] = useState(false);
  useEffect(() => {
    const update = () => setIsOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const nameError = errors.name?.message;
  const descriptionError = errors.description?.message;

  async function onValid(values: CreateGroupFormValues) {
    if (isOffline) {
      toast.error("You’re offline — reconnect to create a group");
      return;
    }
    try {
      const { group } = await create.mutateAsync(values);
      toast.success("Group created");
      onClose();
      reset();
      router.push(`/groups/${group.id}`);
    } catch (e) {
      handleApiError(e, "Could not create group");
    }
  }

  const submit = handleSubmit(onValid, () => {
    toast.error("Please fix the errors before submitting");
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New group"
      description="Name a new circle. You can invite members once it exists."
      aria-label="New group Dialog"
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <div>
          <Label htmlFor="g-name">Group name</Label>
          <Input
            id="g-name"
            {...register("name")}
            placeholder="Apartment 4B, Lagos trip…"
            maxLength={60}
            data-autofocus
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "g-name-error" : undefined}
            className={nameError ? "border-flamingo" : undefined}
          />
          {nameError && (
            <p id="g-name-error" role="alert" className="mt-1 text-xs font-bold text-flamingo">
              {nameError}
            </p>
          )}
        </div>
        <div>
          <Label htmlFor="g-desc">Description (optional)</Label>
          <Textarea
            id="g-desc"
            {...register("description")}
            placeholder="What is this circle for?"
            maxLength={280}
            aria-invalid={descriptionError ? true : undefined}
            aria-describedby={descriptionError ? "g-desc-error" : undefined}
            className={descriptionError ? "border-flamingo" : undefined}
          />
          {descriptionError && (
            <p id="g-desc-error" role="alert" className="mt-1 text-xs font-bold text-flamingo">
              {descriptionError}
            </p>
          )}
          <FieldHint>You can invite members once the group exists.</FieldHint>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            loading={create.isPending}
            disabled={isOffline}
            data-testid="create-group-confirm"
            title={
              isOffline ? "You’re offline — reconnect to create a group" : undefined
            }
          >
            Create group
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
