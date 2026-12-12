import 'package:material_ui/material_ui.dart';
import 'package:papicons/papicons.dart';

/// Une icône papicons : son dessin, tel que le paquet le décrit.
typedef Ico = List<List<dynamic>>;

/// Les icônes de Pata, toutes du jeu papicons (trait arrondi). Un seul endroit pour les choisir :
/// un même geste garde partout le même dessin, ce qui compte pour qui ne lit pas.
abstract final class Ic {
  // Navigation et gestes
  static const Ico check = PapIcons.strokeRoundedTick02;
  // Likelemba : échanger son tour, tirage au sort, remplacer, caisse sociale, amende, nouveau cycle.
  static const Ico echanger = PapIcons.strokeRoundedArrowDataTransferHorizontal;
  static const Ico tirage = PapIcons.strokeRoundedDice;
  static const Ico remplacer = PapIcons.strokeRoundedUserSwitch;
  static const Ico caisseSociale = PapIcons.strokeRoundedFavouriteCircle;
  static const Ico amende = PapIcons.strokeRoundedAlert02;
  static const Ico nouveauCycle = PapIcons.strokeRoundedRepeat;
  static const Ico chevronRight = PapIcons.strokeRoundedArrowRight01;
  static const Ico chevronRightRounded = PapIcons.strokeRoundedArrowRight01;
  static const Ico arrowForwardRounded = PapIcons.strokeRoundedArrowRight02;
  static const Ico close = PapIcons.strokeRoundedCancel01;
  static const Ico cancel = PapIcons.strokeRoundedCancelCircle;
  static const Ico add = PapIcons.strokeRoundedAdd01;
  static const Ico remove = PapIcons.strokeRoundedRemove01;
  static const Ico editOutlined = PapIcons.strokeRoundedPencilEdit01;
  static const Ico copy = PapIcons.strokeRoundedCopy01;
  static const Ico contentPaste = PapIcons.strokeRoundedClipboard;
  static const Ico send = PapIcons.strokeRoundedSent;
  static const Ico shareOutlined = PapIcons.strokeRoundedShare01;
  static const Ico search = PapIcons.strokeRoundedSearch01;
  static const Ico keyboard = PapIcons.strokeRoundedKeyboard;
  static const Ico block = PapIcons.strokeRoundedUnavailable;
  static const Ico swapHoriz = PapIcons.strokeRoundedArrowDataTransferHorizontal;

  // États
  static const Ico checkCircle = PapIcons.strokeRoundedCheckmarkCircle02;
  static const Ico radioButtonUnchecked = PapIcons.strokeRoundedCircle;
  static const Ico hourglassTop = PapIcons.strokeRoundedHourglass;
  static const Ico warningAmberRounded = PapIcons.strokeRoundedAlert02;
  static const Ico reportOutlined = PapIcons.strokeRoundedAlert01;
  static const Ico flagOutlined = PapIcons.strokeRoundedFlag01;
  static const Ico gavel = PapIcons.strokeRoundedJudge;
  static const Ico lockClockOutlined = PapIcons.strokeRoundedLock;
  static const Ico cloudUploadOutlined = PapIcons.strokeRoundedCloudUpload;
  static const Ico cloudOff = PapIcons.strokeRoundedWifiDisconnected01;
  static const Ico refresh = PapIcons.strokeRoundedRefresh;
  static const Ico stop = PapIcons.strokeRoundedStopCircle;
  static const Ico starRounded = PapIcons.strokeRoundedStar;
  static const Ico medaille = PapIcons.strokeRoundedAward01; // score de tontine

  // Confiance
  static const Ico verified = PapIcons.strokeRoundedCheckmarkBadge01;
  static const Ico verifiedUserOutlined = PapIcons.strokeRoundedCheckmarkBadge01;
  static const Ico shieldOutlined = PapIcons.strokeRoundedShield01;

  // Le marché et le stock
  static const Ico storefrontOutlined = PapIcons.strokeRoundedStore01;
  static const Ico inventory2Outlined = PapIcons.strokeRoundedPackage;
  static const Ico shoppingBagOutlined = PapIcons.strokeRoundedShoppingBag01;
  static const Ico localShippingOutlined = PapIcons.strokeRoundedDeliveryTruck01;
  static const Ico directionsWalk = PapIcons.strokeRoundedUserArrowLeftRight;
  static const Ico campaignOutlined = PapIcons.strokeRoundedMegaphone01;

  // Les autres métiers du réseau (« Je suis… ») : maison à louer, terrain, moto, outils.
  static const Ico maison = PapIcons.strokeRoundedHouse01;
  static const Ico terrain = PapIcons.strokeRoundedRealEstate01;
  static const Ico moto = PapIcons.strokeRoundedMotorbike01;
  static const Ico outils = PapIcons.strokeRoundedTools;

  // Argent
  static const Ico payments = PapIcons.strokeRoundedMoney03;
  static const Ico paymentsOutlined = PapIcons.strokeRoundedMoney03;
  static const Ico moneyOff = PapIcons.strokeRoundedMoneyNotFound01;
  static const Ico savingsOutlined = PapIcons.strokeRoundedPiggyBank;
  static const Ico callReceived = PapIcons.strokeRoundedArrowDownLeft01;
  static const Ico southWest = PapIcons.strokeRoundedArrowDownLeft01;
  static const Ico callMade = PapIcons.strokeRoundedArrowUpRight01;
  static const Ico northEast = PapIcons.strokeRoundedArrowUpRight01;
  static const Ico menuBookOutlined = PapIcons.strokeRoundedBook02;
  static const Ico qrCode2 = PapIcons.strokeRoundedQrCode;
  static const Ico qrCodeScanner = PapIcons.strokeRoundedQrCode01;
  static const Ico pin = PapIcons.strokeRoundedPinCode;

  // Les gens
  static const Ico personOutline = PapIcons.strokeRoundedUser;
  static const Ico peopleOutline = PapIcons.strokeRoundedUserGroup03;
  static const Ico groupsOutlined = PapIcons.strokeRoundedUserGroup;

  // Téléphone, messages, voix
  static const Ico phone = PapIcons.strokeRoundedCall02;
  static const Ico phoneDisabled = PapIcons.strokeRoundedCallDisabled02;
  static const Ico phoneAndroid = PapIcons.strokeRoundedSmartPhone01;
  static const Ico smsOutlined = PapIcons.strokeRoundedMessage01;
  static const Ico chatOutlined = PapIcons.strokeRoundedWhatsapp;
  static const Ico notificationsOutlined = PapIcons.strokeRoundedNotification01;
  static const Ico micNone = PapIcons.strokeRoundedMic01;
  static const Ico volumeUp = PapIcons.strokeRoundedVolumeHigh;
  static const Ico wifiTethering = PapIcons.strokeRoundedWifi01;
  static const Ico wifiTetheringOff = PapIcons.strokeRoundedWifiDisconnected01;

  // Dates
  static const Ico eventOutlined = PapIcons.strokeRoundedCalendar03;
  static const Ico todayOutlined = PapIcons.strokeRoundedCalendar01;
  static const Ico dateRangeOutlined = PapIcons.strokeRoundedCalendar02;

  // Photos
  static const Ico photoCameraOutlined = PapIcons.strokeRoundedCamera01;
  static const Ico imageOutlined = PapIcons.strokeRoundedImage01;
  static const Ico hideImageOutlined = PapIcons.strokeRoundedImageNotFound01;
  static const Ico brokenImageOutlined = PapIcons.strokeRoundedImageNotFound01;
}

/// Une icône papicons qui suit le thème comme une icône Material : taille et couleur de l'IconTheme
/// (boutons, barre du haut…) quand on ne les précise pas.
class Icone extends StatelessWidget {
  const Icone(this.icone, {super.key, this.size, this.color, this.epaisseur, this.semanticLabel});

  final Ico icone;
  final double? size;
  final Color? color;

  /// Épaisseur du trait ; un peu plus épais que celui du paquet, pour être vu de loin.
  final double? epaisseur;

  /// Ce que dit le lecteur d'écran (TalkBack) ; sans libellé, l'icône est décorative.
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final theme = IconTheme.of(context);
    final couleur = color ?? theme.color ?? Colors.black;
    final cote = size ?? theme.size ?? 24;
    // PapIcon prend toute la place qu'on lui laisse : on l'enferme dans une case de la taille voulue.
    final dessin = PapIcon(
      icon: icone,
      size: cote,
      color: theme.opacity != null && theme.opacity! < 1 ? couleur.withValues(alpha: theme.opacity) : couleur,
      strokeWidth: epaisseur ?? 2.1,
    );
    final caseIcone = SizedBox.square(dimension: cote, child: Center(child: dessin));
    return semanticLabel == null
        ? ExcludeSemantics(child: caseIcone)
        : Semantics(label: semanticLabel, child: ExcludeSemantics(child: caseIcone));
  }
}
