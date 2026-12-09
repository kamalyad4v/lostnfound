import { ItemDetailView } from "@/components/items/item-detail-view";

export default async function FoundItemDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ItemDetailView id={id} expectedType="found" />;
}
