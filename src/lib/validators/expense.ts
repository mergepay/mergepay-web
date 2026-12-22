/**
 * Expense creation and split validation schemas (#714).
 * Enforces valid amounts, participant allocations, and required metadata for react-hook-form.
 */
export {
  createExpenseFormSchema,
  expenseFormSchema as expenseCreationSchema,
  expenseFormSchema,
  expenseShareSchema,
  splitCalculatorSchema,
  type ExpenseFormSchemaOptions,
  type ExpenseFormValues,
  type SplitCalculatorValues,
} from "../validations/expense";
