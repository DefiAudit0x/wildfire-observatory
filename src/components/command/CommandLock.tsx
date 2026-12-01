import { useState } from "react";
import { Crown, Eye } from "lucide-react";
import { Language } from "../../types";
import { apiFetch } from "../../utils/adminApi";
import { Button } from "../ui/Button";
import { Card, CardDescription, CardTitle } from "../ui/Card";
import { Input } from "../ui/Input";

interface CommandLockProps {
  lang: Language;
  onUnlocked: () => void;
}

export default function CommandLock({ lang, onUnlocked }: CommandLockProps) {
  const isArabic = lang === "ar";
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [validating, setValidating] = useState(false);

  const handleUnlock = async () => {
    if (validating) return;
    setValidating(true);
    setError("");
    try {
      const res = await apiFetch("/api/auth/central-command", "POST", { password });
      const data = await res.json();
      if (data.valid) {
        onUnlocked();
      } else {
        setError(isArabic ? "كلمة السر غير صحيحة" : "Mot de passe incorrect");
      }
    } catch {
      setError(isArabic ? "فشل الاتصال بالخادم" : "Erreur de connexion au serveur");
    } finally {
      setValidating(false);
    }
  };

  return (
    <section className="col-span-12 mx-auto mt-12 w-full max-w-md" aria-labelledby="command-lock-title">
      <Card variant="status" className="space-y-6 text-center shadow-[0_8px_40px_rgba(0,0,0,0.6)]">
        <div className="mx-auto flex size-16 items-center justify-center rounded-card border border-warning bg-warning text-on-semantic">
          <Crown className="size-8" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <CardTitle role="heading" aria-level={2} id="command-lock-title" className="text-xl text-warning">
            {isArabic ? "القيادة المركزية" : "Commandement Central"}
          </CardTitle>
          <CardDescription>
            {isArabic
              ? "لوحة تحكم شاملة — يُسمح بالدخول فقط للمسؤولين المفوّضين"
              : "Tableau de bord central — Accès réservé aux responsables autorisés"}
          </CardDescription>
        </div>
        <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void handleUnlock(); }}>
          <Input
            type="password"
            label={isArabic ? "كلمة السر" : "Mot de passe"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={isArabic ? "كلمة السر" : "Mot de passe"}
            disabled={validating}
            autoFocus
            dir={isArabic ? "rtl" : "ltr"}
            error={error || undefined}
            // Fix 33 (CLK-1): the pre-refactor input called handleUnlock
            // directly on Enter. The form's onSubmit covers real browsers,
            // but jsdom's fireEvent.keyDown does not trigger implicit form
            // submission — without this handler an Enter never reaches the
            // unlock flow at all. preventDefault stops the form from
            // submitting a second time for the same Enter in real browsers;
            // the validating guard dedupes any repeat.
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void handleUnlock();
              }
            }}
          />
          <Button type="submit" variant="secondary" size="lg" loading={validating} loadingLabel={isArabic ? "جارٍ التحقق..." : "Vérification..."}>
            <Eye className="size-4" aria-hidden="true" />
            {isArabic ? "الدخول إلى القيادة المركزية" : "Accéder au Commandement"}
          </Button>
        </form>
      </Card>
    </section>
  );
}
