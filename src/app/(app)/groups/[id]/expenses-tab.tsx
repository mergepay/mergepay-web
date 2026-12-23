"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "../../../../components/ui/button";
import { generateExpensesCsv, generateSettlementsCsv, downloadCsv } from "../../../../lib/csv-export";

interface ExpensesTabProps {
  expenses: any[];
  settlements?: any[];
  groupName?: string;
}

export function ExpensesTab({ expenses, settlements = [], groupName = "group" }: ExpensesTabProps) {
  const [isExporting, setIsExporting] = useState(false);

  const handleExport = () => {
    setIsExporting(true);
    try {
      const sanitizedGroupName = groupName.toLowerCase().replace(/[^a-z0-9]/g, "-");
      if (expenses && expenses.length > 0) {
        const expensesCsv = generateExpensesCsv(expenses);
        downloadCsv(`${sanitizedGroupName}-expenses.csv`, expensesCsv);
      }
      if (settlements && settlements.length > 0) {
        const settlementsCsv = generateSettlementsCsv(settlements);
        downloadCsv(`${sanitizedGroupName}-settlements.csv`, settlementsCsv);
      }
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          onClick={handleExport}
          disabled={isExporting || (!expenses?.length && !settlements?.length)}
          className="gap-2 border-2 border-black bg-yellow-300 text-black hover:bg-yellow-400 font-bold shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </Button>
      </div>
    </div>
  );
}
