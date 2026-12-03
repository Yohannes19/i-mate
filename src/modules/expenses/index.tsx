import { ReceiptIcon } from "@/app/icons";
import type { AppModule } from "../types";

function ExpensesPage() {
  return (
    <>
      <h1 className="scoreboard text-5xl">Expenses</h1>
      <p className="mt-3 text-lg text-ink-soft">Coming up next.</p>
    </>
  );
}

function ExpensesHomeCard() {
  return null;
}

export const expenses: AppModule = {
  id: "expenses",
  name: "Expenses",
  path: "/expenses",
  Icon: ReceiptIcon,
  Page: ExpensesPage,
  HomeCard: ExpensesHomeCard,
};
