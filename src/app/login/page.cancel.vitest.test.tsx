import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import LoginPage from "./page";
import * as stellar from "@/lib/stellar";
import { useAuth as useAuthStore } from "@/lib/auth-store";

const mockReplace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: vi.fn(),
  }),
}));

const mockLogin = vi.fn();
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    token: null,
    restoring: false,
    login: mockLogin,
    isLoading: false,
    user: null,
    isAuthenticated: false,
    logout: vi.fn(),
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/lib/stellar", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stellar")>();
  return {
    ...actual,
    isFreighterAvailable: vi.fn(),
    getWalletNetwork: vi.fn().mockResolvedValue(null),
  };
});


import { toast } from "sonner";

// #1017: a pending Freighter sign-in can be cancelled, and a late answer
// from the abandoned attempt does not touch the UI.
describe("LoginPage pending connection cancel (#1017)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clear();
    useAuthStore.getState().clearWalletError();
    sessionStorage.clear();
    vi.mocked(stellar.isFreighterAvailable).mockResolvedValue(true);
  });

  it("shows Cancel only while connecting and returns to the idle button", async () => {
    mockLogin.mockReturnValue(new Promise(() => {})); // Freighter never answers
    render(<LoginPage />);
    expect(screen.queryByTestId("login-connect-cancel")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("login-connect"));
    const cancel = await screen.findByTestId("login-connect-cancel");
    expect(screen.getByTestId("login-connect")).toBeDisabled();

    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByTestId("login-connect-cancel")).not.toBeInTheDocument());
    expect(screen.getByTestId("login-connect")).toBeEnabled();
    expect(screen.getByTestId("login-connect")).toHaveTextContent("Connect Freighter");
    expect(toast.info).toHaveBeenCalled();
  });

  it("ignores a rejection that arrives after Cancel and allows a fresh attempt", async () => {
    let rejectLate!: (e: unknown) => void;
    mockLogin.mockReturnValueOnce(new Promise((_, rej) => (rejectLate = rej)));
    render(<LoginPage />);
    fireEvent.click(screen.getByTestId("login-connect"));
    fireEvent.click(await screen.findByTestId("login-connect-cancel"));

    rejectLate(new stellar.UserRejectedError());
    await new Promise((r) => setTimeout(r, 0));
    expect(useAuthStore.getState().walletError).toBeNull();
    expect(toast.warning).not.toHaveBeenCalled();

    mockLogin.mockResolvedValueOnce({ id: "u1" });
    fireEvent.click(screen.getByTestId("login-connect"));
    await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
  });
});
