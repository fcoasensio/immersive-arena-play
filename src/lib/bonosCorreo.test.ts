import { describe, expect, it } from "vitest";
import { construirCorreoBonoActivo, BONO_FONDO_EMAIL_URL } from "../../supabase/functions/_shared/bonos-correo.ts";
import { CONDICIONES_BONO } from "./bonosRegalo";

const bono = {
  codigo: "BR-K7M2-9XQ4",
  token: "token-de-prueba",
  experiencia: "a_elegir" as const,
  num_personas: 4,
  destinatario_nombre: "Lucía",
  de_nombre: "Mamá",
  dedicatoria: "¡Feliz cumpleaños!",
  comprador_nombre: "Francisco",
  caduca_at: "2027-07-01T10:00:00.000Z",
};

describe("correo del bono activado", () => {
  it("incluye el diseño ilustrado, los datos personalizados y el enlace A5", () => {
    const html = construirCorreoBonoActivo(bono).html;
    expect(html).toContain(BONO_FONDO_EMAIL_URL);
    expect(html).toContain("Bono regalo");
    expect(html).toContain("Lucía");
    expect(html).toContain("Mamá");
    expect(html).toContain("¡Feliz cumpleaños!");
    expect(html).toContain("Laser Tag o Realidad Virtual");
    expect(html).toContain("4 personas");
    expect(html).toContain("BR-K7M2-9XQ4");
    expect(html).toContain("1 de julio de 2027");
    expect(html).toContain("Descargar o imprimir el bono en A5");
    expect(html).toContain("https://shootandrunweb.lovable.app/bono/token-de-prueba");
  });

  it("incluye todas las condiciones y escapa los datos personales", () => {
    const html = construirCorreoBonoActivo({ ...bono, destinatario_nombre: "<Lucía>" }).html;
    for (const condicion of CONDICIONES_BONO) expect(html).toContain(condicion);
    expect(html).toContain("&lt;Lucía&gt;");
    expect(html).not.toContain("<Lucía>");
  });
});
