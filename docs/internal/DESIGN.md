# Design system

## Direction: a well-run front desk

The owner opens this between two customers. The interface should feel like a tidy reception desk: everything has a place, and the one thing that needs a person stands out.

| Decision | Why |
|---|---|
| Cool near-white and ink surfaces, 1px lines, small corners | Reads as an organised desk. Lines group content without floating cards. |
| Shadow only on things that float (menus, dialogs, toasts) | Shadow then means "on top", nothing else. |
| Evergreen primary, from one variable | Calm and uncommon among chatbot tools. A client can replace it. |
| Marigold means "a person is needed" and nothing else | The owner learns one signal. Never use it for warnings, sales badges or decoration. |
| Schibsted Grotesk for headings, Public Sans for text | Clear at small sizes, tabular numbers, rupee sign. Both self-hosted. |
| Large title, small everything else | Hierarchy comes from type, not from boxes or colour. |

Not used: gradients, glass, glow, emoji as icons, uppercase eyebrows, icons in coloured circles.

## Words

Write for a shop owner. Say *knowledge, website, file, answer, page, passage*. Never *embedding, vector, chunk, crawl, RAG, LLM, prompt*. Sentence case. Buttons say what happens ("Delete lead"). An error says what happened and what to do next. An empty state says what will appear and offers the first step.

## Tokens (`app/globals.css`)

Tailwind's default palette is removed, so only these exist. Never write a hex value in a component. The exception is a chatbot's own colour, which is data: use `style` with `readableInk(color)`.

| Group | Classes |
|---|---|
| Surfaces | `bg-canvas` page, `bg-surface` panel, `bg-raised` floating, `bg-sunken` inset, `bg-hover` |
| Text | `text-ink`, `text-muted` secondary, `text-subtle` least important |
| Lines | `border-line` dividers, `border-line-strong` controls (3:1) |
| Primary | `bg-primary` with `text-primary-ink`; `text-primary-text` for links and selected; `bg-primary-soft`, `border-primary-line` |
| Needs a person | `bg-attention` with `text-attention-ink`; `text-attention-text`, `bg-attention-soft`, `border-attention-line` |
| Status | `success`, `info`, `danger`, each with `-soft` and `-line`; `bg-danger-fill` with white text |
| Charts | `var(--chart-1)`, `var(--chart-2)`, `var(--chart-3)`. Add direct labels or a legend; do not rely on colour alone |

- **Themes**: each token is one `light-dark(light, dark)` value and `<html data-theme>` picks the side. Do not write `dark:` classes. Add `theme-light` or `theme-dark` to force a theme on one part.
- **Type**: `text-xs` 12, `sm` 14 (interface), `base` 16 (reading), `lg` 18, `xl` 22, `2xl` 28 (page title), `3xl` 36, `4xl` 48 (landing only). `tnum` for numbers in columns.
- **Corners**: `rounded-sm` badge, `rounded-md` control, `rounded-lg` panel, `rounded-xl` chat window.
- **Motion**: 100 to 200 ms, only for things that appear. Reduced motion is handled globally.

### White label

`BRAND_NAME`, `BRAND_LOGO_URL`, `BRAND_COLOR` and `BRAND_SUPPORT_EMAIL` are read when the server runs. Use `useBrand()` in client code and `getBrand()` on the server. Never type the product name in a component. The server sets `--brand` and a readable `--brand-ink`, and every primary shade derives from them with contrast limits. Any colour stays readable, but a yellow or orange brand weakens the "needs a person" signal, so advise against it.

## Data

```tsx
const { data, error, isLoading, reload, mutate } = useApi<Paginated<Lead>>("/leads", { params: { page, q, status } });
// null as the path waits. refreshInterval: 2500 polls.

const remove = useAction((id: string) => api.delete(`/leads/${id}`), { success: "Lead deleted", onSuccess: reload });
<Button loading={remove.pending} onClick={() => void remove.run(lead.id)}>Delete</Button>

const { user, workspace, can, logout } = useSession();   // dashboard pages only
{can("delete_records") && ...}                           // permissions: lib/permissions.ts
```

- `api.get/post/put/patch/delete`, `api.upload(path, file)`, `api.download(path, filename, { params })`, and `for await (const event of api.stream<StreamEvent>(path, body, { signal }))`.
- Every failure is an `ApiError` with `code`, `message`, `fields`, `status`, `requestId`. Session renewal is automatic.
- Types are in `types/index.ts`, dates and numbers in `lib/format.ts`.
- When a view closes, stop its stream by aborting `signal`.

## A complete list page

```tsx
"use client";

export function LeadsPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Lead | null>(null);
  const { data, error, reload } = useApi<Paginated<Lead>>("/leads", { params: { page, q } });

  return (
    <>
      <PageHeader title="Leads" description="People who left their contact details." actions={<Button>Add lead</Button>} />
      <Panel title="All leads" flush actions={<SearchInput label="Search leads" value={q} onChange={(text) => { setQ(text); setPage(1); }} />}>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <SkeletonRows />
        ) : data.items.length === 0 ? (
          <EmptyState icon={<Users />} title={q ? "No leads match" : "No leads yet"}>When a visitor leaves contact details, they appear here.</EmptyState>
        ) : (
          <DataTable
            caption="Leads"
            rows={data.items}
            rowKey={(lead) => lead.id}
            onRowClick={setOpen}
            columns={[
              { key: "name", header: "Name", cell: (lead) => lead.name },
              { key: "status", header: "Status", cell: (lead) => <StatusPill kind="lead" status={lead.status} /> },
              { key: "created", header: "Received", align: "right", cell: (lead) => formatRelative(lead.created_at) },
            ]}
          />
        )}
        {data && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onChange={setPage} />}
      </Panel>
      <Sheet open={open !== null} onOpenChange={() => setOpen(null)} title={open?.name ?? ""}>...</Sheet>
    </>
  );
}
```

Handle all four states every time: loading, error, empty, data. A failed load is never shown as empty.

## Forms

```tsx
const form = useForm({
  initial: { email: "" },
  validate: ({ email }) => ({ email: checkEmail(email) }),   // undefined means fine
  onSubmit: async (values) => { await api.post("/team/invites", values); },
});

<form onSubmit={form.handleSubmit} noValidate className="grid gap-5">
  {form.formError && <Notice tone="danger">{form.formError}</Notice>}
  <Field label="Email" hint="They get a link to join." error={form.errors.email} required>
    <Input type="email" {...form.field("email")} />
  </Field>
  <Button type="submit" loading={form.submitting}>Send invitation</Button>
</form>
```

`Field` connects label, hint and error to the one control inside it. Errors from the API land on their field, and focus moves to the first problem.

## Components (`components/ui`)

| File | Use |
|---|---|
| `button` | `Button` (`variant` primary, secondary, ghost, danger, attention; `size` sm, md, lg; `loading`), `ButtonLink`, `IconButton` (`label` required). One primary per view. In server components: `buttonClass()` from `button-styles` |
| `input` | `Input` (`leading`, `trailing`), `PasswordInput`, `Textarea`, `Select` (`options`), `SearchInput` (waits until typing stops) |
| `choice` | `Checkbox`, `Switch` (saves at once), `RadioCards` (choices that need explaining), `SegmentedControl` (2 to 4 short choices) |
| `text-list` | `TextList`: a short list of texts, each in its own field |
| `code-block` | `CodeBlock`: code to read or copy |
| `color-field` | `ColorField`: ready colours, picker and code |
| `badge` | `StatusPill kind="conversation\|source\|ticket\|priority\|lead"`, `statusOptions(kind)` for filters, `Badge`, `CountBadge` (waiting or unread only) |
| `card` | `Card`; `Panel` (`title`, `actions`, `footer`, `flush` for tables) |
| `table` | `DataTable`: first column is the title and covers the row; stacks when narrow. `corner` for a row menu, `hideWhenStacked` |
| `dialog` | `Dialog` (short task), `Sheet` (record details), `ConfirmDialog` (`typeToConfirm` for severe actions; closes when `onConfirm` resolves) |
| `menu` | `Menu` with `trigger`, `MenuItem` (`href`, `icon`, `tone="danger"`), `MenuChoice`, `MenuLabel`, `MenuSeparator` |
| `tabs` | `Tabs` with a `TabPanel` per value |
| `states` | `EmptyState`, `ErrorState`, `Skeleton`, `SkeletonRows` |
| `notice` | `Notice tone="info\|success\|danger\|attention"` inside a page |
| `toast` | `useToast().success()` and `.error()` for the result of an action |
| `stat` | `StatGroup` around `Stat` (`change` 0.12 is +12%, `lowerIsBetter`) |
| `page-header`, `pagination`, `avatar`, `copy-button`, `tooltip`, `spinner` | As named. A tooltip never holds essential information |

Shared product parts, ready for the dashboard pages:

| Part | For |
|---|---|
| `chat/test-chat` `TestChat` | Private test conversation with streaming, sources, stop and retry |
| `chat/bot-preview` `BotPreview` | The real chat window from unsaved settings |
| `chat/answer` `Answer`, `chat/chat-frame` `Bubble` | Messages in the inbox |
| `knowledge/file-drop`, `answer-form`, `source-item` | Knowledge page |
| `app/problem` `Problem` | A failed change in place; links to the plans when the plan is the reason |
| `app/no-access` `NoAccess` | A page the person's role does not include |
| `install/snippet-box`, `install-check`, `install-guide` | Install page |

## Before a screen is done

1. Looked at in 360, 768 and 1440 pixels, light and dark. No sideways scrolling at 360.
2. Works with the keyboard only, with visible focus. Targets are at least 24 px.
3. Loading, error, empty and long-text states were seen.
4. axe reports nothing. `npm run lint`, `typecheck`, `test` and `build` pass.
