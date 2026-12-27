import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GlobalRateControl } from "../components/shared/DocumentFields";
import { useAppStore } from "../stores/app-store";

describe("GlobalRateControl", () => {
  beforeEach(() => {
    useAppStore.setState({ language: "EN" });
  });

  it("refuses a negative rate", () => {
    const onRateChange = vi.fn();
    render(
      <GlobalRateControl enabled rate={100} unit="hours" onEnabledChange={() => {}} onRateChange={onRateChange} onUnitChange={() => {}} />
    );
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "-50" } });
    expect(onRateChange).toHaveBeenLastCalledWith(0);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "120.5" } });
    expect(onRateChange).toHaveBeenLastCalledWith(120.5);
  });
});
