import { format } from "date-fns";

export interface ExportExpense {
  id: string;
  title: string;
  amount: number;
  currency?: string;
  paidBy?: { name?: string | null; email?: string | null } | null;
  createdAt: string | Date;
  category?: string | null;
  splits?: Array<{ user?: { name?: string | null; email?: string | null } | null; amount?: number }> | null;
  txHash?: string | null;
}

export interface ExportSettlement {
  id: string;
  amount: number;
  currency?: string;
  fromUser?: { name?: string | null; email?: string | null } | null;
  toUser?: { name?: string | null; email?: string | null } | null;
  createdAt: string | Date;
  txHash?: string | null;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  if (str.includes(",") || str.includes("\"") || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateExpensesCsv(expenses: ExportExpense[]): string {
  const headers = ["ID", "Title", "Amount", "Currency", "Paid By", "Category", "Date", "Transaction Hash"];
  const rows = expenses.map((exp) => {
    const dateStr = exp.createdAt ? format(new Date(exp.createdAt), "yyyy-MM-dd HH:mm:ss") : "";
    const payer = exp.paidBy?.name || exp.paidBy?.email || "Unknown";
    return [
      escapeCsvCell(exp.id),
      escapeCsvCell(exp.title),
      escapeCsvCell(exp.amount),
      escapeCsvCell(exp.currency || "USD"),
      escapeCsvCell(payer),
      escapeCsvCell(exp.category),
      escapeCsvCell(dateStr),
      escapeCsvCell(exp.txHash),
    ].join(",");
  });
  return [headers.join(","), ...rows].join("\n");
}

export function generateSettlementsCsv(settlements: ExportSettlement[]): string {
  const headers = ["ID", "From", "To", "Amount", "Currency", "Date", "Transaction Hash"];
  const rows = settlements.map((set) => {
    const dateStr = set.createdAt ? format(new Date(set.createdAt), "yyyy-MM-dd HH:mm:ss") : "";
    const from = set.fromUser?.name || set.fromUser?.email || "Unknown";
    const to = set.toUser?.name || set.toUser?.email || "Unknown";
    return [
      escapeCsvCell(set.id),
      escapeCsvCell(from),
      escapeCsvCell(to),
      escapeCsvCell(set.amount),
      escapeCsvCell(set.currency || "USD"),
      escapeCsvCell(dateStr),
      escapeCsvCell(set.txHash),
    ].join(",");
  });
  return [headers.join(","), ...rows].join("\n");
}

export function downloadCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
