import {
  ArrowLeftRight,
  BookOpen,
  Bus,
  Clapperboard,
  Coffee,
  Coins,
  CreditCard,
  Gift,
  HandCoins,
  HeartPulse,
  House,
  Landmark,
  Lightbulb,
  PiggyBank,
  Plane,
  Scale,
  Shapes,
  ShoppingBag,
  Smartphone,
  Tag,
  Users,
  Utensils,
  Wallet,
  Banknote,
  type LucideIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import type { AccountType, Category, Transaction } from "@/domain/schema";

type Look = [LucideIcon, hue: number];

/** Danh mục mặc định có biểu tượng riêng; danh mục tự tạo dùng nhãn chung. */
const categoryLooks: Record<string, Look> = {
  "Ăn uống": [Utensils, 45],
  "Cà phê": [Coffee, 70],
  "Di chuyển": [Bus, 235],
  "Mua sắm": [ShoppingBag, 330],
  "Gia đình": [Users, 280],
  "Tiền nhà": [House, 255],
  "Điện nước": [Lightbulb, 95],
  "Giải trí": [Clapperboard, 305],
  "Sức khỏe": [HeartPulse, 15],
  "Học tập": [BookOpen, 190],
  "Quà tặng": [Gift, 350],
  "Du lịch": [Plane, 215],
  Khác: [Shapes, 268],
  Lương: [Banknote, 150],
  Thưởng: [Coins, 85],
  "Thu nhập khác": [HandCoins, 135],
};
const accountLooks: Record<AccountType, Look> = {
  cash: [Wallet, 85],
  bank: [Landmark, 262],
  ewallet: [Smartphone, 305],
  savings: [PiggyBank, 350],
  credit: [CreditCard, 40],
};

function Tile({ look: [Icon, hue], className = "" }: { look: Look; className?: string }) {
  return (
    <span aria-hidden className={`tile ${className}`} style={{ "--h": hue } as CSSProperties}>
      <Icon />
    </span>
  );
}
const lookOf = (category?: Category): Look => (category && categoryLooks[category.name]) || [Tag, 268];

export const CategoryTile = ({ category, className }: { category?: Category; className?: string }) => <Tile look={lookOf(category)} className={className} />;
export const AccountTile = ({ type, className }: { type: AccountType; className?: string }) => <Tile look={accountLooks[type]} className={className} />;
export function TransactionTile({ t, category }: { t: Transaction; category?: Category }) {
  if (t.type === "transfer") return <Tile look={[ArrowLeftRight, 220]} />;
  if (t.type === "adjustment") return <Tile look={[Scale, 70]} />;
  return <Tile look={category ? lookOf(category) : [t.type === "income" ? HandCoins : Shapes, 268]} />;
}
export function CategoryGlyph({ category }: { category: Category }) {
  const [Icon] = lookOf(category);
  return <Icon aria-hidden className="size-4" />;
}
