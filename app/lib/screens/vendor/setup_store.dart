import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/api.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../widgets/face.dart';
import '../../widgets/media.dart';
import '../../widgets/ui.dart';
import '../shared/store_page.dart';
import 'vendor_store.dart';

/// Three short steps, one question group per screen: who you are, what you sell, then a preview and launch.
class SetupStoreScreen extends ConsumerStatefulWidget {
  const SetupStoreScreen({super.key});
  @override
  ConsumerState<SetupStoreScreen> createState() => _SetupStoreScreenState();
}

class _SetupStoreScreenState extends ConsumerState<SetupStoreScreen> {
  static const categories = [
    'Phones & accessories', 'Fashion & clothing', 'Beauty & personal care', 'Home & kitchen',
    'Electronics & gadgets', 'Food & groceries', 'Auto parts', 'Building & hardware', 'Something else',
  ];
  static const channels = ['Instagram', 'WhatsApp', 'A physical shop', 'Jiji or another marketplace', 'I am not selling yet'];

  final name = TextEditingController();
  final bio = TextEditingController();
  final city = TextEditingController();
  String? logoKey;
  String? category;
  String channel = 'Instagram';
  int step = 0;
  bool busy = false;

  void _next() {
    if (step == 0 && name.text.trim().isEmpty) return toast(context, 'Give your store a name.');
    if (step == 1 && category == null) return toast(context, 'Pick what best describes what you sell.');
    setState(() => step++);
  }

  Future<void> _create() async {
    setState(() => busy = true);
    final r = await guarded(context, () => Api.i.post('/vendor/store', {
          'name': name.text.trim(), 'bio': bio.text.trim(), 'city': city.text.trim(), 'logoKey': logoKey,
          'category': category ?? '', 'sellsOn': channel,
        }));
    if (!mounted) return;
    setState(() => busy = false);
    if (r == null) return;
    ref.invalidate(meProvider);
    ref.invalidate(vendorStoreProvider);
    await ref.read(modeProvider.notifier).set('vendor');
    if (!mounted) return;
    context.go('/v/home');
    showShareSheet(context, r.s('slug'), name.text.trim());
  }

  Widget _pick(String label, String? value, List<String> items, void Function(String?) onChanged) => Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: DropdownButtonFormField<String>(
          value: value, isExpanded: true, onChanged: onChanged,
          icon: const Icon(Icons.keyboard_arrow_down_rounded),
          decoration: InputDecoration(labelText: label),
          items: [for (final i in items) DropdownMenuItem(value: i, child: Text(i, style: const TextStyle(fontWeight: FontWeight.w600)))],
        ),
      );

  Widget _body(String first) {
    switch (step) {
      case 0:
        return Column(children: [
          GestureDetector(
            onTap: () async {
              final k = await pickAndUploadImages(context);
              if (k.isNotEmpty) setState(() => logoKey = k.first);
            },
            child: Stack(children: [
              FaceAvatar(name.text.isEmpty ? 'store' : name.text, size: 96, imageKey: logoKey),
              Positioned(right: 0, bottom: 0, child: Container(padding: const EdgeInsets.all(7), decoration: const BoxDecoration(color: KT.orange, shape: BoxShape.circle), child: const Icon(Icons.photo_camera_rounded, size: 16, color: KT.ink))),
            ]),
          ),
          const SizedBox(height: 18),
          Text('Hi $first, let\'s set up your store', style: KT.h2, textAlign: TextAlign.center),
          const SizedBox(height: 6),
          Text('Buyers see this first. You can change it any time.', style: KT.body, textAlign: TextAlign.center),
          const SizedBox(height: 22),
          KtField(name, 'Store name', hint: 'e.g. Lagos Phone Parts', onChanged: (_) => setState(() {})),
          KtField(city, 'City'),
        ]);
      case 1:
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Center(child: Text('What do you sell?', style: KT.h2, textAlign: TextAlign.center)),
          const SizedBox(height: 6),
          Center(child: Text('This helps buyers find you.', style: KT.body, textAlign: TextAlign.center)),
          const SizedBox(height: 22),
          _pick('Which category fits best?', category, categories, (v) => setState(() => category = v)),
          _pick('Where do you sell the most today?', channel, channels, (v) => setState(() => channel = v ?? channel)),
          KtField(bio, 'About your store', maxLines: 3, hint: 'What you sell and where you ship from'),
        ]);
      default:
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Center(child: Text('Your store is almost ready', style: KT.h2, textAlign: TextAlign.center)),
          const SizedBox(height: 18),
          KtCard(child: Row(children: [
            FaceAvatar(name.text, size: 56, imageKey: logoKey), const SizedBox(width: 14),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(name.text.trim(), style: KT.h3),
              Text([if (category != null) category!, if (city.text.trim().isNotEmpty) city.text.trim()].join(' · '), style: KT.small),
            ])),
          ])),
          const SizedBox(height: 12),
          KtCard(color: KT.mint, child: Column(children: [
            _Point(Icons.link_rounded, 'You get a link and QR code to share on WhatsApp, Instagram or in person.'),
            _Point(Icons.photo_library_rounded, 'Before a delivery is inspected you upload at least 3 photos and a video of the goods.'),
            _Point(Icons.trending_up_rounded, 'New suppliers get a 10% deposit when they accept an order. It grows as you complete orders.', last: true),
          ])),
        ]);
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = ref.watch(meProvider).asData?.value;
    final first = (me?.s('name') ?? '').trim().split(' ').first;
    return Scaffold(
      appBar: AppBar(
        leading: IconButton(icon: const Icon(Icons.arrow_back_rounded), onPressed: () async {
          if (step > 0) return setState(() => step--);
          await ref.read(modeProvider.notifier).set('customer');
          if (context.mounted) context.go('/c/explore');
        }),
        title: Text('Open your store', style: KT.h3),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
        child: Constrain(max: 480, child: Column(children: [
          Container(
            padding: const EdgeInsets.fromLTRB(22, 26, 22, 22),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(28), boxShadow: const [BoxShadow(color: Color(0x14101114), blurRadius: 30, offset: Offset(0, 12))]),
            child: Column(children: [
              AnimatedSwitcher(duration: const Duration(milliseconds: 220), child: KeyedSubtree(key: ValueKey(step), child: _body(first.isEmpty ? 'there' : first))),
              const SizedBox(height: 10),
              Row(children: [
                if (step > 0) ...[
                  Expanded(child: KtButton('Back', kind: BtnKind.soft, onPressed: () => setState(() => step--))),
                  const SizedBox(width: 12),
                ],
                Expanded(child: step < 2
                    ? KtButton('Continue', kind: BtnKind.orange, onPressed: _next)
                    : KtButton('Create store', kind: BtnKind.orange, loading: busy, onPressed: _create)),
              ]),
              const SizedBox(height: 18),
              Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                for (var i = 0; i < 3; i++) AnimatedContainer(
                  duration: const Duration(milliseconds: 200), margin: const EdgeInsets.symmetric(horizontal: 4),
                  width: i == step ? 22 : 8, height: 8,
                  decoration: BoxDecoration(color: i == step ? KT.orange : KT.line, borderRadius: BorderRadius.circular(8)),
                ),
              ]),
            ]),
          ),
        ])),
      ),
    );
  }
}

class _Point extends StatelessWidget {
  final IconData icon;
  final String text;
  final bool last;
  const _Point(this.icon, this.text, {this.last = false});
  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.only(bottom: last ? 0 : 12),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icon, color: KT.green, size: 22), const SizedBox(width: 12),
          Expanded(child: Text(text, style: KT.body.copyWith(fontSize: 13.5, color: KT.ink))),
        ]),
      );
}
