# Zaalvoetbal Drankbeurt

Mobielvriendelijke app voor de spelers, speeldagen en drankbeurten van het team. De app gebruikt gewone HTML, CSS en JavaScript-modules; er is geen build-stap of package manager nodig.

## Publiceren op GitHub Pages

1. Vul `firebase-config.js` in met de Firebase-configuratie van je webapp.
2. Schakel in de repository-instellingen GitHub Pages in met **Deploy from a branch**, branch `main` en map `/ (root)`.
3. Open de getoonde Pages-URL. De eerste gebruiker maakt in Firestore automatisch een open speeldag aan.

## Firebase instellen

Maak een Firebase-project, activeer Firestore Database en registreer een webapp. Kopieer de webconfiguratie naar `firebase-config.js`. De configwaarden zijn geen servergeheimen; beveiliging moet in Firestore Security Rules worden afgedwongen.

De app gebruikt precies deze collecties:

- `teams/{teamId}/players/{playerId}` met `name`, `active` en `createdAt`.
- `teams/{teamId}/sessions/{sessionId}` met `date`, `status`, `drinkPlayerId`, `attendance` en `completedAt`.

De ingevoerde teampincode is de `teamId` in het Firestore-pad. De app test de toegang met een query op `teams/{teamId}/players` en bewaart de pincode op het apparaat. Firestore Security Rules moeten de benodigde lees- en schrijfacties voor de gekozen toegangsopzet toestaan. Omdat de browser de teamcode zelf als pad opgeeft, is deze code alleen een eenvoudige toegangspoort en geen echte authenticatie: Firestore Rules kunnen niet bewijzen dat iemand de code als geheim heeft ontvangen. Gebruik voor vertrouwelijke gegevens Firebase Authentication met passende regels of een server-side authenticatie-oplossing; maak de database niet publiek leesbaar/schrijfbaar.

Wanneer Firestore `permission-denied` teruggeeft bij de pincodecontrole, verschijnt **Onjuiste teampincode**. Zorg dat je Firestore-regels toegang tot de gekozen teamcollectie toestaan en deel de teamcode alleen met teamleden.

## Schermen

- **Speeldag:** aanwezigheid, gasten, drankbeurtberekening, datum wijzigen, afronden of overslaan.
- **Stand & Spelers:** scores op basis van afgeronde speeldagen en spelers toevoegen/archiveren.
- **Historie:** afgeronde en overgeslagen speeldagen, met correctie van de drankbeurt.

De interface bevat een webmanifest en mobiele metadata voor toevoegen aan het beginscherm. Firebase wordt geladen via de officiële Firebase Web SDK CDN-modules (v11).
