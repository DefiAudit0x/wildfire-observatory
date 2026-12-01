import { Button } from "./Button";
import { Input, Textarea, Select } from "./Input";
import { Card, CardTitle, CardDescription } from "./Card";
import { Dialog } from "./Dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./Tabs";
import { Tooltip } from "./Tooltip";
import { DropdownMenu, DropdownMenuItem } from "./DropdownMenu";
import { Popover } from "./Popover";
import { Skeleton } from "./Skeleton";
import { Alert } from "./Alert";
import { Badge } from "./Badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption } from "./Table";
import { ToastStackAdapter, Toaster, toast } from "./Toast";

export const primitiveNames = ["Button", "Input", "Textarea", "Select", "Card", "Dialog", "Tabs", "Tooltip", "DropdownMenu", "Popover", "Skeleton", "Alert", "Table", "Badge", "Toast"] as const;
export type PrimitiveName = typeof primitiveNames[number];
export interface PrimitiveExampleProps { name: PrimitiveName; dir?: "rtl" | "ltr"; openOverlays?: boolean }
/** Workshop/test fixtures only; this module is never imported by application screens. */
export function PrimitiveExample({ name, dir = "rtl", openOverlays = false }: PrimitiveExampleProps) {
  const ar = dir === "rtl";
  const text = ar ? { action: "تأكيد", cancel: "إلغاء", name: "الاسم", description: "الوصف", status: "الحالة", active: "نشط", reports: "البلاغات", teams: "الفرق", details: "التفاصيل", loading: "جار التحميل", error: "يرجى التحقق من البيانات", help: "معلومات إضافية", caption: "قائمة البلاغات" } : { action: "Confirmer", cancel: "Annuler", name: "Nom", description: "Description", status: "Statut", active: "Actif", reports: "Signalements", teams: "Équipes", details: "Détails", loading: "Chargement", error: "Veuillez vérifier les données", help: "Informations supplémentaires", caption: "Liste des signalements" };
  switch (name) {
    case "Button": return <div className="flex flex-wrap gap-3">{(["primary", "danger", "secondary", "ghost", "destructive"] as const).map(variant => <Button key={variant} variant={variant}>{text.action}</Button>)}<Button size="sm">{text.action}</Button><Button size="lg">{text.action}</Button><Button loading loadingLabel={text.loading}>{text.action}</Button><Button disabled>{text.action}</Button><Button iconOnly aria-label={text.details}><span aria-hidden="true">+</span></Button></div>;
    case "Input": return <div className="grid gap-4"><Input label={text.name} description={text.help} /><Input label={text.name} error={text.error} defaultValue="!" /><Input label={text.name} disabled /><Input label={text.name} loading /></div>;
    case "Textarea": return <Textarea label={text.description} description={text.help} />;
    case "Select": return <Select label={text.status}><option value="active">{text.active}</option><option value="reports">{text.reports}</option></Select>;
    case "Card": return <div className="grid gap-4">{(["page", "elevated", "status"] as const).map(variant => <Card key={variant} variant={variant}><CardTitle>{text.reports}</CardTitle><CardDescription>{text.description}</CardDescription></Card>)}</div>;
    case "Dialog": return <Dialog dir={dir} defaultOpen={openOverlays} title={text.details} description={text.description} closeLabel={text.cancel} trigger={<Button>{text.details}</Button>}><Input label={text.name} /><Button>{text.action}</Button></Dialog>;
    case "Tabs": return <Tabs dir={dir} defaultValue="reports"><TabsList aria-label={text.details}><TabsTrigger value="reports">{text.reports}</TabsTrigger><TabsTrigger value="teams">{text.teams}</TabsTrigger></TabsList><TabsContent value="reports">{text.reports}</TabsContent><TabsContent value="teams">{text.teams}</TabsContent></Tabs>;
    case "Tooltip": return <Tooltip dir={dir} content={text.help} open={openOverlays || undefined}><Button variant="secondary">{text.details}</Button></Tooltip>;
    case "DropdownMenu": return <DropdownMenu dir={dir} defaultOpen={openOverlays} label={text.details} trigger={<Button>{text.details}</Button>}><DropdownMenuItem>{text.reports}</DropdownMenuItem><DropdownMenuItem>{text.teams}</DropdownMenuItem><DropdownMenuItem disabled>{text.cancel}</DropdownMenuItem></DropdownMenu>;
    case "Popover": return <Popover dir={dir} defaultOpen={openOverlays} label={text.details} closeLabel={text.cancel} trigger={<Button>{text.details}</Button>}><p>{text.help}</p><Input label={text.name} /></Popover>;
    case "Skeleton": return <Skeleton label={text.loading} className="h-16 w-64" />;
    case "Alert": return <div className="grid gap-4">{(["info", "success", "warning", "danger"] as const).map(variant => <Alert key={variant} title={text.status} variant={variant}>{text.description}</Alert>)}</div>;
    case "Table": return <Table responsive="list"><TableCaption>{text.caption}</TableCaption><TableHeader><TableRow><TableHead>{text.name}</TableHead><TableHead>{text.status}</TableHead></TableRow></TableHeader><TableBody><TableRow><TableCell data-label={text.name}>{text.reports}</TableCell><TableCell data-label={text.status}><Badge tone="success">{text.active}</Badge></TableCell></TableRow><TableRow><TableCell data-label={text.name}>{text.teams}</TableCell><TableCell data-label={text.status}>{text.active}</TableCell></TableRow></TableBody></Table>;
    case "Badge": return <div className="flex flex-wrap gap-3">{(["severity", "status", "role", "coverage"] as const).map(variant => <Badge key={variant} variant={variant}>{text.active}</Badge>)}{(["danger", "warning", "success", "info", "neutral"] as const).map(tone => <Badge key={tone} tone={tone}>{text.status}</Badge>)}</div>;
    case "Toast": return <><Button onClick={() => toast.success(text.action)}>{text.action}</Button><Toaster dir={dir} containerAriaLabel={text.status} /><ToastStackAdapter toasts={[{ id: "example", type: "success", message: text.active }]} /></>;
  }
}
