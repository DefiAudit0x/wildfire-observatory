import { useState } from "react";
import { Users, Search } from "lucide-react";
import { UserLocationData } from "./StatCards";
import { Card, CardTitle } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { Input } from "../ui/Input";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "../ui/Table";

interface ActiveUsersTableProps {
  isArabic: boolean;
  activeUsers: UserLocationData[];
}

export default function ActiveUsersTable({ isArabic, activeUsers }: ActiveUsersTableProps) {
  const [search, setSearch] = useState("");
  const filtered = activeUsers.filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return u.name.toLowerCase().includes(q) || u.role.toLowerCase().includes(q) || u.deviceId.toLowerCase().includes(q);
  });
  const roleLabel = (role: string) => role === "official" ? (isArabic ? "رسمي" : "Officiel") : role === "volunteer" ? (isArabic ? "متطوع" : "Bénévole") : (isArabic ? "مواطن" : "Citoyen");

  return (
    <Card variant="elevated" className="overflow-hidden p-0 shadow-[0_4px_25px_rgba(0,0,0,0.3)]">
      <div className="flex items-center gap-2 border-b border-border-subtle px-4 py-3">
        <Users className="size-4 text-info" aria-hidden="true" />
        <CardTitle className="text-label">{isArabic ? "المستخدمون النشطون" : "Utilisateurs actifs"}</CardTitle>
        <Badge variant="coverage" tone="info" className="text-[10px]">({activeUsers.length})</Badge>
      </div>
      <div className="border-b border-border-subtle px-4 py-3">
        <div className="flex items-end gap-2">
          <Search className="mb-3 size-4 text-muted" aria-hidden="true" />
          <Input
            label={isArabic ? "ابحث بالاسم، الدور، أو ID..." : "Rechercher par nom, rôle, ID..."}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={isArabic ? "ابحث بالاسم، الدور، أو ID..." : "Rechercher par nom, rôle, ID..."}
            wrapperClassName="min-w-0 flex-1"
          />
        </div>
      </div>
      <Table responsive="list" aria-label={isArabic ? "المستخدمون النشطون" : "Utilisateurs actifs"}>
        <TableCaption className="sr-only">{isArabic ? "المستخدمون النشطون" : "Utilisateurs actifs"}</TableCaption>
        <TableHeader className="bg-page">
          <TableRow>
            <TableHead>{isArabic ? "الاسم" : "Nom"}</TableHead>
            <TableHead>{isArabic ? "الدور" : "Rôle"}</TableHead>
            <TableHead>Lat</TableHead>
            <TableHead>Lng</TableHead>
            <TableHead>{isArabic ? "آخر ظهور" : "Dernière vue"}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.map((u) => (
            <TableRow key={u.deviceId} className="hover:bg-slate-800/40">
              <TableCell data-label={isArabic ? "الاسم" : "Nom"} className="font-bold">{u.name}</TableCell>
              <TableCell data-label={isArabic ? "الدور" : "Rôle"}><Badge variant="role" tone={u.role === "official" ? "warning" : u.role === "volunteer" ? "success" : "neutral"} className="text-[10px]">{roleLabel(u.role)}</Badge></TableCell>
              <TableCell data-label="Lat" className="font-mono text-muted">{u.lat.toFixed(4)}</TableCell>
              <TableCell data-label="Lng" className="font-mono text-muted">{u.lng.toFixed(4)}</TableCell>
              <TableCell data-label={isArabic ? "آخر ظهور" : "Dernière vue"} className="font-mono text-muted">{new Date(u.lastSeen).toLocaleTimeString()}</TableCell>
            </TableRow>
          ))}
          {filtered.length === 0 && activeUsers.length > 0 && <TableRow><TableCell data-label={isArabic ? "الحالة" : "Statut"} colSpan={5} className="py-8 text-center text-label text-muted">{isArabic ? "لا نتائج مطابقة للبحث" : "Aucun résultat pour cette recherche"}</TableCell></TableRow>}
          {activeUsers.length === 0 && <TableRow><TableCell data-label={isArabic ? "الحالة" : "Statut"} colSpan={5} className="py-8 text-center text-label text-muted">{isArabic ? "لا يوجد مستخدمون نشطون حالياً" : "Aucun utilisateur actif pour le moment"}</TableCell></TableRow>}
        </TableBody>
      </Table>
    </Card>
  );
}
