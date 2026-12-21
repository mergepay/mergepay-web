"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Label, FieldHint, FieldError } from "@/components/ui/input";
import { useCreateGroup } from "@/lib/queries";
import { handleApiError } from "@/lib/errorHandler";
import {
  createGroupFormSchema,
  type CreateGroupFormValues,
} from "@/lib/validators";

export function CreateGroupDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const create = useCreateGroup();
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

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateGroupFormValues>({
    resolver: zodResolver(createGroupFormSchema),
    mode: "onBlur",
    defaultValues: { name: "", description: "" },
  });

  const onSubmit = handleSubmit(
    async (values) => {
      if (isOffline) {
        toast.error("You’re offline — reconnect to create a group");
        return;
      }
      try {
        const { group } = await create.mutateAsync(values);
        toast.success("Group created");
        onClose();
        reset({ name: "", description: "" });
        router.push(`/groups/${group.id}`);
      } catch (e) {
        handleApiError(e, "Could not create group");
      }
    },
    () => {
      toast.error("Please fix the errors before submitting");
    }
  );

  const nameError = errors.name?.message;
  const descriptionError = errors.description?.message;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New group"
      description="Name a new circle. You can invite members once it exists."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <Label htmlFor="g-name">Group name</Label>
          <Input
            id="g-name"
            placeholder="Apartment 4B, Lagos trip…"
            maxLength={60}
            data-autofocus
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "g-name-error" : undefined}
            className={nameError ? "border-flamingo" : undefined}
            {...register("name")}
          />
          <FieldError id="g-name-error">{nameError}</FieldError>
        </div>
        <div>
          <Label htmlFor="g-desc">Description (optional)</Label>
          <Textarea
            id="g-desc"
            placeholder="What is this circle for?"
            maxLength={280}
            aria-invalid={descriptionError ? true : undefined}
            aria-describedby={descriptionError ? "g-desc-error" : undefined}
            className={descriptionError ? "border-flamingo" : undefined}
            {...register("description")}
          />
          <FieldError id="g-desc-error">{descriptionError}</FieldError>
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
