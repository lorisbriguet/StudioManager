import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ModelMenu } from "../components/agents/ModelMenu";
import { useAppStore } from "../stores/app-store";

describe("ModelMenu", () => {
  beforeEach(() => useAppStore.setState({ language: "EN" }));

  it("says the model isn't known yet rather than the bare word Model", () => {
    render(<ModelMenu label="Model" value={null} currentLabel={null} onChange={() => {}} />);
    expect(screen.getByLabelText("Model")).toHaveTextContent("Model not known yet");
  });
});
