-- Korijeni: Upload-Tuer schliessen. Einmal im Supabase SQL Editor ausfuehren.
-- Uspomene gibt es nicht mehr, deshalb braucht niemand mehr Fotos in den Speicher "foto" hochzuladen.
-- Lesen bleibt erlaubt (die Startfotos der Personen liegen dort), nur das Hochladen wird gesperrt.
drop policy if exists "korijeni upload" on storage.objects;
