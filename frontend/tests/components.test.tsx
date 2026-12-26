import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { useForm } from "@/hooks/use-form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, PasswordInput, SearchInput } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { DataTable } from "@/components/ui/table";

describe("Field", () => {
  it("connects the label, hint and error to the control", () => {
    render(
      <Field label="Email" hint="We never share it" error="Enter your email">
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText("Email");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription("Enter your email We never share it");
  });

  it("shows and hides a password", async () => {
    render(
      <Field label="Password">
        <PasswordInput autoComplete="current-password" />
      </Field>,
    );
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
  });
});

describe("useForm", () => {
  function Form({ onSubmit }: { onSubmit: () => Promise<void> }) {
    const form = useForm({
      initial: { email: "" },
      validate: ({ email }) => ({ email: email ? undefined : "Enter your email" }),
      onSubmit,
    });
    return (
      <form ref={form.formRef} onSubmit={form.handleSubmit} noValidate>
        <Field label="Email" error={form.errors.email}>
          <Input {...form.field("email")} />
        </Field>
        <p>{form.formError}</p>
        <Button type="submit">Save</Button>
      </form>
    );
  }

  it("stops an incomplete form and moves to the field", async () => {
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByLabelText("Email")).toHaveFocus());
  });

  it("puts a server error on its field, and anything else on the form", async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(new ApiError({ code: "x", message: "General", fields: { email: "Already used" } }))
      .mockRejectedValueOnce(new ApiError({ code: "x", message: "Server is down" }));
    render(<Form onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Email"), "a@b.co");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Already used")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Server is down")).toBeVisible();
  });
});

describe("ConfirmDialog", () => {
  function Example({ onConfirm }: { onConfirm: () => Promise<void> }) {
    const [open, setOpen] = useState(true);
    return (
      <ConfirmDialog open={open} onOpenChange={setOpen} title="Delete workspace" confirmLabel="Delete" typeToConfirm="Acme" onConfirm={onConfirm}>
        This cannot be undone.
      </ConfirmDialog>
    );
  }

  it("needs the exact text, stays open on failure and closes on success", async () => {
    const onConfirm = vi
      .fn()
      .mockRejectedValueOnce(new ApiError({ code: "x", message: "Not allowed" }))
      .mockResolvedValueOnce(undefined);
    render(<Example onConfirm={onConfirm} />);
    const confirm = screen.getByRole("button", { name: "Delete" });
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox"), "Acme");
    await userEvent.click(confirm);
    expect(await screen.findByText("Not allowed")).toBeVisible();
    await userEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("lists", () => {
  it("opens a row from its first cell, also with the keyboard", async () => {
    const onRowClick = vi.fn();
    render(
      <DataTable
        caption="Leads"
        rows={[{ id: "1", name: "Ravi", email: "r@x.in" }]}
        rowKey={(row) => row.id}
        onRowClick={onRowClick}
        columns={[
          { key: "name", header: "Name", cell: (row) => row.name },
          { key: "email", header: "Email", cell: (row) => row.email },
        ]}
      />,
    );
    screen.getByRole("button", { name: "Ravi" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenCalledWith(expect.objectContaining({ id: "1" }));
  });

  it("searches once after typing stops, and clears at once", async () => {
    const onChange = vi.fn();
    render(<SearchInput label="Search leads" value="" onChange={onChange} delayMs={30} />);
    await userEvent.type(screen.getByRole("searchbox"), "ravi");
    await waitFor(() => expect(onChange).toHaveBeenCalledExactlyOnceWith("ravi"));
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(""));
  });

  it("hides paging when there is one page and stops at the ends", () => {
    const { rerender, container } = render(<Pagination page={1} pageSize={25} total={25} onChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<Pagination page={3} pageSize={25} total={60} onChange={() => {}} />);
    expect(screen.getByText("51–60 of 60")).toBeVisible();
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  });
});
