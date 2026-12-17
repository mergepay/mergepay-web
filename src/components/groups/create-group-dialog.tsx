"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Label, FieldHint, FieldError } from "@/components/ui/input";
import { useCreateGroup } from "@/lib/queries";
import { handleApiError } from "@/lib/errorHandler";
import {
  groupCreationSchema,
  type GroupCreationValues,
} from "@/lib/validations/group";

export function CreateGroupDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const create = useCreateGroup();
  
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<GroupCreationValues>({
    resolver: zodResolver(groupCreationSchema),
    mode: "onBlur",
    defaultValues: {
      name: "",
      currency: "USDC",
      memberPublicKeys: [],
    },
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

  async function onSubmit(data: GroupCreationValues) {
    if (isOffline) {
      toast.error("You’re offline — reconnect to create a group");
      return;
    }

    try {
      const { group } = await create.mutateAsync({
        name: data.name,
        description: undefined,
      });
      toast.success("Group created");
      onClose();
      reset();
      router.push(`/groups/${group.id}`);
    } catch (e) {
      handleApiError(e, "Could not create group");
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New group"
      description="Name a new circle. You can invite members once it exists."
    >
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <Label htmlFor="g-name">Group name</Label>
          <Input
            id="g-name"
            placeholder="Apartment 4B, Lagos trip…"
            maxLength={50}
            data-autofocus
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? "g-name-error" : "g-name-hint"}
            disabled={isSubmitting}
            className={errors.name ? "border-flamingo" : undefined}
            {...register("name")}
          />
          <FieldHint id="g-name-hint">1–50 characters.</FieldHint>
          <FieldError id="g-name-error">{errors.name?.message}</FieldError>
        </div>
        <div>
          <FieldHint>You can invite members once the group exists.</FieldHint>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            loading={create.isPending || isSubmitting}
            disabled={isOffline || isSubmitting}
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
