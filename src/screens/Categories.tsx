import { Archive, ArchiveRestore, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { ZodError } from "zod";
import { GlassTabs } from "@/components/liquid-glass";
import { repo } from "@/db/repo";
import { fieldErrors, type Category, type CategoryType } from "@/domain/schema";
import { useData } from "@/ui/data";
import { CategoryTile } from "@/ui/icons";
import { notify, notifyError } from "@/ui/notify";
import { openSheet, SheetBody, SheetFooter, useDirty, useSheet } from "@/ui/overlays";
import { Button, Choices, IconButton, Notice, Screen, Section, TextField } from "@/ui/parts";
import { RowGroup } from "./TransactionRow";

const typeLabels: Record<CategoryType, string> = { expense: "Chi tiêu", income: "Thu nhập" };
const openForm = (type: CategoryType, edit?: Category) => openSheet(edit ? "Sửa danh mục" : "Danh mục mới", <CategoryForm type={type} edit={edit} />, { form: true });

export function Categories() {
  const { categories } = useData();
  const [type, setType] = useState<CategoryType>("expense");
  const list = categories.filter((c) => c.type === type).toSorted((a, b) => a.name.localeCompare(b.name, "vi"));
  const groups = [
    { title: undefined, items: list.filter((c) => !c.archived) },
    { title: "Đã lưu trữ", items: list.filter((c) => c.archived) },
  ].filter((g) => g.items.length);
  return (
    <Screen title="Danh mục" back="/them" actions={<IconButton icon={Plus} label="Thêm danh mục" onClick={() => openForm(type)} />}>
      <GlassTabs
        aria-label="Loại danh mục"
        size="lg"
        className="flex w-full *:flex-1 min-[720px]:w-90"
        value={type}
        onValueChange={setType}
        options={(["expense", "income"] as const).map((value) => ({ value, label: typeLabels[value] }))}
      />
      {groups.map((g) => (
        <Section key={g.title ?? "active"} title={g.title}>
          <RowGroup>
            {g.items.map((c) => (
              <button key={c.id} type="button" onClick={() => openForm(c.type, c)} className={`flex w-full items-center gap-3 px-4 py-3 text-left font-medium transition-colors active:bg-raised ${c.archived ? "text-muted" : ""}`}>
                <CategoryTile category={c} />
                <span className="truncate">{c.name}</span>
              </button>
            ))}
          </RowGroup>
        </Section>
      ))}
    </Screen>
  );
}

function CategoryForm({ type: initialType, edit }: { type: CategoryType; edit?: Category }) {
  const { close } = useSheet();
  const [name, setName] = useState(edit?.name ?? "");
  const [type, setType] = useState(edit?.type ?? initialType);
  const [error, setError] = useState<string>();
  const [inUse, setInUse] = useState(Boolean(edit));
  useEffect(() => {
    if (edit) repo.categoryInUse(edit.id).then(setInUse, notifyError);
  }, [edit]);
  useDirty(name !== (edit?.name ?? "") || type !== (edit?.type ?? initialType));

  async function save() {
    try {
      await repo.saveCategory({ id: edit?.id, name, type });
      notify(edit ? "Đã lưu danh mục" : "Đã tạo danh mục", { description: name.trim() });
      close();
    } catch (e) {
      if (e instanceof ZodError) setError(fieldErrors(e).name);
      else setError((e as Error).message);
    }
  }
  async function toggleArchive() {
    try {
      await repo.archiveCategory(edit!.id, !edit!.archived);
      notify(edit!.archived ? "Đã bỏ lưu trữ" : "Đã lưu trữ danh mục", { description: edit!.name });
      close();
    } catch (e) {
      notifyError(e);
    }
  }
  return (
    <>
      <SheetBody>
        <TextField label="Tên danh mục" value={name} onChange={(v) => (setName(v), setError(undefined))} error={error} maxLength={60} />
        {inUse ? (
          <Notice>Danh mục {typeLabels[type].toLowerCase()} này đã được dùng nên không đổi loại được.</Notice>
        ) : (
          <Choices legend="Loại" value={type} onChange={(v) => setType(v as CategoryType)} options={(["expense", "income"] as const).map((value) => ({ value, label: typeLabels[value] }))} />
        )}
        {edit && (
          <Button kind="soft" className="w-full" icon={edit.archived ? <ArchiveRestore /> : <Archive />} onClick={toggleArchive}>
            {edit.archived ? "Bỏ lưu trữ" : "Lưu trữ danh mục"}
          </Button>
        )}
      </SheetBody>
      <SheetFooter>
        <Button className="flex-1" onClick={save}>
          {edit ? "Lưu thay đổi" : "Tạo danh mục"}
        </Button>
      </SheetFooter>
    </>
  );
}
