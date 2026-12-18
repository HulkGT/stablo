/* Korijeni: zaštićeni poslužitelj s prijavom (Cloudflare Worker).
   Stablo i fotografije vide samo prijavljeni članovi obitelji. */
window.CFG = {
  server: 'https://djc-bank.denis-jozic.workers.dev',
  /* stari otvoreni spremnik, samo za jednokratni prijenos; nakon prijenosa i zatvaranja izbrisati */
  old: { url: 'https://bcpigffggjgxjvzbovho.supabase.co', key: 'sb_publishable_kn1gh9CvDmoM3rB2M_7z3g_aqOpCnJe', table: 'tree' }
};
