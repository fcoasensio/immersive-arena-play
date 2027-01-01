import { useEffect } from "react";
import { Link } from "react-router-dom";

const GAME_URL = "https://shootandrun-4gb5ymqt.manus.game";

const TagZombi = () => {
  useEffect(() => {
    window.location.replace(GAME_URL);
  }, []);

  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-6 bg-background px-6 text-center text-foreground">
      <h1 className="text-2xl font-semibold" translate="no">Abriendo virtual-shootandrun…</h1>
      <p className="text-muted-foreground">Vas a jugar en la página de Manus.</p>
      <a href={GAME_URL} className="rounded-md bg-primary px-6 py-3 font-semibold text-primary-foreground">
        <span translate="no">Abrir virtual-shootandrun</span>
      </a>
      <Link to="/" className="text-sm underline">Volver a la página principal</Link>
    </main>
  );
};
export default TagZombi;
