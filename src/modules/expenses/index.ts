import { ReceiptIcon } from "@/app/icons";
import type { AppModule } from "../types";
import { ExpensesHomeCard } from "./HomeCard";
import { ExpensesPage } from "./ExpensesPage";

export const expenses: AppModule = {
  id: "expenses",
  name: "Expenses",
  path: "/expenses",
  Icon: ReceiptIcon,
  Page: ExpensesPage,
  HomeCard: ExpensesHomeCard,
};
