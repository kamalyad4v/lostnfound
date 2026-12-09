import {
  Backpack,
  BookOpen,
  Calculator,
  CupSoda,
  Glasses,
  Headphones,
  IdCard,
  KeyRound,
  Laptop,
  Package,
  PenTool,
  PlugZap,
  Shirt,
  Smartphone,
  Umbrella,
  Wallet,
  Watch,
} from "lucide-react";

const ICON_MAP = {
  wallet: Wallet,
  phone: Smartphone,
  earphones: Headphones,
  laptop: Laptop,
  charger: PlugZap,
  keys: KeyRound,
  id_card: IdCard,
  bag: Backpack,
  bottle: CupSoda,
  calculator: Calculator,
  watch: Watch,
  glasses: Glasses,
  book: BookOpen,
  stationery: PenTool,
  clothing: Shirt,
  umbrella: Umbrella,
  other: Package,
} as const;

export function CategoryIcon({
  category,
  className = "h-5 w-5",
}: {
  category: string;
  className?: string;
}) {
  const key = category as keyof typeof ICON_MAP;
  const Icon = ICON_MAP[key] || Package;
  return <Icon className={className} />;
}
