# vmware-esxi (édition Pro)

API **SOAP vim25** (`/sdk`) commune à ESXi et vCenter, via `ctx.connectors.rest` (l'API REST n'existe pas sur ESXi seul). Détail : `docs/modules/vmware-esxi.md`.

## Invariants
- XML : tout passe par `toXml` (`backend/soap.js`), jamais de concaténation. L'**ordre des éléments** suit le WSDL (champs hérités d'abord) ; une structure lue se renvoie telle quelle.
- Session : un cookie par instance (`session.js`), jamais un `Login` par appel.
- Écriture : toujours `write(env, viaApi, viaSsh)` ; repli SSH seulement sur `RESTRICTED` et ESXi autonome. Arguments shell par `q()`, valeurs `.vmx` par `vmxLine()`.
- Erreurs : codes seulement, jamais `faultstring`.
- Réseau portant une interface VMkernel : protégé.
- Tests : `test/vmware-esxi.test.js` (faux vSphere SOAP). Aucun essai sur ESXi/vCenter réel à ce jour.
