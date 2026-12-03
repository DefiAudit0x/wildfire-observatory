import { useState } from "react";
import { Send, CheckCircle, BadgeCheck, AlertTriangle } from "lucide-react";
import { Language } from "../types";
import { MAGHREB_REGIONS } from "../data/maghrebRegions";
import { isValidMaghrebPhone, normalizeMaghrebPhone } from "../utils/phone";
import { apiFetch } from "../utils/adminApi";
import { Card, CardDescription } from "./ui/Card";
import { Badge } from "./ui/Badge";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import { Select } from "./ui/Select";

interface VolunteerRegistrationProps {
  lang: Language;
}

const WILAYAS_LIST = MAGHREB_REGIONS;

export default function VolunteerRegistration({ lang }: VolunteerRegistrationProps) {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [wilaya, setWilaya] = useState("");
  const [type, setType] = useState<"volunteer" | "official">("volunteer");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [honeypot, setHoneypot] = useState("");

  const isArabic = lang === "ar";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName || !phone || !wilaya) {
      setErrorMsg(isArabic ? "يرجى ملء الحقول الإلزامية" : "Veuillez remplir les champs obligatoires");
      return;
    }

    // ARC-L17: one shared Maghreb phone policy (src/utils/phone.ts) — the four
    // inline regexes that used to live here moved there verbatim.
    // Fix 29 (VOL-1): validate AND send the normalized (E.164) form — the
    // server schema judges the raw string, so validating a cleaned string
    // and sending the raw one let spaced numbers and 8-digit Tunisian
    // numbers pass the client and die on the server.
    // Fix 39 (Fix 29 follow-up): the wilaya is a required field, so its
    // country resolves the 0[567] DZ/MA/LY collision for free — no new UI.
    const wilayaCountry = MAGHREB_REGIONS.find((w) => `${w.nameAr} (${w.nameFr})` === wilaya)?.country;
    const normalizedPhone = normalizeMaghrebPhone(phone, wilayaCountry);
    if (!isValidMaghrebPhone(normalizedPhone)) {
      setErrorMsg(isArabic
        ? "رقم الهاتف غير صحيح. يرجى إدخال رقم مغاربي صالح (مثال: 0550123456 أو +213550123456)."
        : "Numéro invalide. Veuillez entrer un numéro maghrébin valide (ex: 0550123456 ou +213550123456).");
      return;
    }

    if (honeypot) return;

    setErrorMsg("");
    setIsSubmitting(true);

    try {
      // Fix 39 (VOL-2): the raw fetch had no ceiling — a stalled request
      // left the form disabled forever. apiFetch adds the 15 s house
      // ceiling; the abort surfaces as a network error in the existing
      // catch and finally re-enables the button.
      const res = await apiFetch("/api/volunteer/register", "POST", { fullName, phone: normalizedPhone, email: email || undefined, wilaya, type });
      if (res.ok) {
        setSuccess(true);
        setFullName(""); setPhone(""); setEmail(""); setWilaya(""); setType("volunteer");
      } else {
        setErrorMsg(isArabic ? "فشل التسجيل، حاول مجدداً" : "Échec de l'inscription, réessayez");
      }
    } catch (err) {
      setErrorMsg(isArabic ? "خطأ في الاتصال بالخادم" : "Erreur de connexion");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (success) {
    return (
      <Card variant="page" className="border-phosphor/20 p-6 text-center space-y-4" dir={isArabic ? "rtl" : "ltr"}>
        <div className="inline-flex p-3 bg-phosphor/20 text-phosphor rounded-card">
          <CheckCircle className="h-10 w-10" />
        </div>
        <Badge tone="success" className="mx-auto bg-phosphor/10 border-phosphor/20">
          <BadgeCheck className="h-3.5 w-3.5" />
          {isArabic ? "قيد المراجعة" : "En cours d'examen"}
        </Badge>
        <h2 className="text-lg text-text font-bold">
          {isArabic ? "تم استلام طلب التسجيل!" : "Demande reçue avec succès !"}
        </h2>
        <CardDescription className="text-sm text-muted leading-relaxed max-w-sm mx-auto">
          {isArabic
            ? "سيقوم فريق الإدارة بمراجعة طلبك وإصدار رمز اعتماد خاص بك خلال 24 ساعة. سيتم إرسال الرمز عبر رسالة نصية أو اتصال هاتفي."
            : "L'équipe d'administration examinera votre demande et vous attribuera un code d'accréditation sous 24h. Vous serez notifié par SMS ou appel."}
        </CardDescription>
        <Button variant="secondary" className="border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-700" onClick={() => setSuccess(false)}>
          {isArabic ? "تسجيل متطوع آخر" : "Inscrire un autre volontaire"}
        </Button>
      </Card>
    );
  }

  return (
    <Card variant="page" className="bg-panel border-border p-5 space-y-4" dir={isArabic ? "rtl" : "ltr"}>
      <div className="flex items-center gap-2.5">
        <div className="p-2 bg-phosphor/10 border border-phosphor/20 rounded-card text-phosphor">
          <BadgeCheck className="h-5 w-5" />
        </div>
        <div>
          <h2 className="font-extrabold text-base text-text">
            {isArabic ? "التسجيل كمتطوع ميداني" : "Devenir volontaire terrain"}
          </h2>
          <p className="text-[10px] text-muted">
            {isArabic
              ? "احصل على رمز اعتماد خاص بك لتوثيق بلاغاتك فورياً وجعلها موثوقة رسمياً"
              : "Obtenez votre code d'accréditation pour certifier vos signalements instantanément"}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div style={{ display: "none" }} aria-hidden="true">
          <input type="text" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} tabIndex={-1} autoComplete="off" />
        </div>

        <Input
          label={isArabic ? "الاسم الكامل *" : "Nom complet *"}
          value={fullName}
          onChange={e => setFullName(e.target.value)}
          required
          placeholder={isArabic ? "الاسم الكامل *" : "Nom complet *"}
          className="bg-page border-border py-2.5 text-xs placeholder:text-muted"
        />

        <Input
          label={isArabic ? "رقم الهاتف * (مثال: 0550123456)" : "Téléphone * (ex: 0550123456)"}
          value={phone}
          onChange={e => setPhone(e.target.value)}
          required
          dir="ltr"
          placeholder={isArabic ? "رقم الهاتف * (مثال: 0550123456)" : "Téléphone * (ex: 0550123456)"}
          className="bg-page border-border py-2.5 text-xs placeholder:text-muted"
        />

        <Input
          label={isArabic ? "البريد الإلكتروني (اختياري)" : "Email (optionnel)"}
          value={email}
          onChange={e => setEmail(e.target.value)}
          type="email"
          dir="ltr"
          placeholder={isArabic ? "البريد الإلكتروني (اختياري)" : "Email (optionnel)"}
          className="bg-page border-border py-2.5 text-xs placeholder:text-muted"
        />

        <Select
          label={isArabic ? "نوع العضوية" : "Type"}
          value={type}
          onChange={e => {
            const nextType = e.target.value;
            if (nextType === "volunteer" || nextType === "official") setType(nextType);
          }}
          required
          className="bg-page border-border py-2.5 text-xs appearance-none cursor-pointer"
        >
          <option value="volunteer">{isArabic ? "نوع العضوية: متطوع ميداني" : "Type : Bénévole de terrain"}</option>
          <option value="official">{isArabic ? "نوع العضوية: جهة رسمية / هيئة وطنية" : "Type : Organisme officiel"}</option>
        </Select>

        <Select
          label={isArabic ? "الولاية" : "Wilaya"}
          value={wilaya}
          onChange={e => setWilaya(e.target.value)}
          required
          className="bg-page border-border py-2.5 text-xs appearance-none cursor-pointer"
        >
          <option value="">{isArabic ? "-- اختر ولاية *" : "-- Choisir Wilaya *"}</option>
          {WILAYAS_LIST.map((w, idx) => (
            <option key={idx} value={`${w.nameAr} (${w.nameFr})`}>{isArabic ? w.nameAr : w.nameFr}</option>
          ))}
        </Select>

        {errorMsg && (
          <Alert title={errorMsg} variant="danger" className="bg-danger/5 py-2 px-3 text-xs">
            <span className="inline-flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5 shrink-0" /></span>
          </Alert>
        )}

        <Button type="submit" loading={isSubmitting} variant="secondary" className="w-full py-3 bg-emerald-700 border-emerald-700 hover:bg-emerald-700 text-white text-xs font-black">
          <Send className="h-4 w-4" />
          <span>{isArabic ? "إرسال طلب التسجيل" : "Soumettre la demande"}</span>
        </Button>

        <p className="text-[9px] text-muted italic text-center leading-relaxed">
          {isArabic
            ? "بعد المراجعة، سيتم تخصيص رمز اعتماد خاص بك يمكنك استخدامه فوراً لتوثيق كل بلاغاتك الميدانية مستقبلاً."
            : "Après examen, un code d'accréditation personnel vous sera attribué pour certifier tous vos futurs signalements."}
        </p>
      </form>
    </Card>
  );
}
