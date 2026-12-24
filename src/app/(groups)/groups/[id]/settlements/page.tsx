import { redirect } from "next/navigation";

export default function GroupSettlementsRedirect({ params }: { params: { id: string } }) {
  redirect(`/groups/${params.id}`);
}
