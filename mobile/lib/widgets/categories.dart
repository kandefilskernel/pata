import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';

/// Catégories proposées par l'équipe Pata (administration), à toucher au lieu d'écrire.
/// Le champ reste libre : sans réseau, ou pour une catégorie absente, le vendeur écrit lui-même.
class SuggestionsCategories extends StatefulWidget {
  const SuggestionsCategories({super.key, required this.champ});
  final TextEditingController champ;

  @override
  State<SuggestionsCategories> createState() => _SuggestionsCategoriesState();
}

class _SuggestionsCategoriesState extends State<SuggestionsCategories> {
  List<String> _categories = const [];

  @override
  void initState() {
    super.initState();
    _charger();
  }

  Future<void> _charger() async {
    try {
      final liste = await context.read<ApiClient>().get('/categories') as List<dynamic>;
      if (mounted) setState(() => _categories = liste.map((c) => c['nom'] as String).toList());
    } on HorsLigneException {
      // Pas de suggestions sans réseau.
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_categories.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: ListenableBuilder(
        listenable: widget.champ,
        builder: (context, _) => Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final c in _categories)
              ChoiceChip(
                label: Text(c, style: const TextStyle(fontSize: 16)),
                selected: widget.champ.text.trim().toLowerCase() == c.toLowerCase(),
                onSelected: (_) => widget.champ.text = c,
              ),
          ],
        ),
      ),
    );
  }
}
