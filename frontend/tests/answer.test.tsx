import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { Answer } from "@/components/chat/answer";

const source = { n: 1, title: "Delivery", url: "https://shop.example/delivery", excerpt: "We charge ₹79.", type: "website" as const };

it("ties marks to sources, drops marks without one, and shows the quote on demand", async () => {
  render(<Answer text="Delivery is ₹79 [1]. Returns are free [4]." sources={[source]} />);
  expect(screen.queryByText("4")).not.toBeInTheDocument();
  expect(screen.queryByText("We charge ₹79.")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Source 1" }));
  expect(screen.getByText("We charge ₹79.")).toBeVisible();
  expect(screen.getByRole("link", { name: /Open page/ })).toHaveAttribute("href", source.url);
});

it("never turns answer text into live HTML or scripts", () => {
  const { container } = render(
    <Answer text={'<img src=x onerror="alert(1)"> [click](javascript:alert(1)) ![x](https://track.example/p.gif)'} sources={[]} />,
  );
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("a")?.getAttribute("href") ?? "").not.toContain("javascript");
});
