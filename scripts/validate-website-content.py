"""Focused offline content validation; Phase 2 image checks use existing Pillow."""

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / 'docs/website-content'
NAMES = ('master-information.json', 'bilingual-content.json', 'media-inventory.json', 'asset-manifest.json')
documents = {name: json.loads((CONTENT / name).read_text(encoding='utf-8')) for name in NAMES}
for path in [*CONTENT.iterdir(), Path(__file__)]:
    if not path.is_file():
        continue
    text = path.read_text(encoding='utf-8')
    assert '\ufffd' not in text, f'Invalid replacement character: {path}'
    assert all(line == line.rstrip() for line in text.splitlines()), f'Trailing whitespace: {path}'
register = (CONTENT / 'source-and-verification-register.md').read_text(encoding='utf-8')
release = (ROOT / 'docs/RELEASE-AND-SERVICES.md').read_text(encoding='utf-8')
source_ids = re.findall(r'^\| (SRC-[A-Z0-9-]+) \|', register, re.M)
release_ids = re.findall(r'^\| (RM-PR-\d{3}) \|', release, re.M)
assert len(source_ids) == len(set(source_ids)), 'Duplicate source IDs'
assert len(release_ids) == len(set(release_ids)), 'Duplicate release IDs'
assert {f'RM-PR-{i:03}' for i in range(1, 44)} <= set(release_ids), 'Missing release requirements'
statuses = set(documents['master-information.json']['verificationStatuses'])
assert statuses == {'OWNER_PROVIDED', 'SOURCE_DOCUMENTED', 'VERIFIED', 'SAMPLE', 'PENDING_VERIFICATION', 'CONFLICTING_INFORMATION', 'NOT_AVAILABLE'}


def bilingual(value):
    assert set(value) == {'en', 'hi'}, f'Missing language: {value}'
    assert isinstance(value['en'], str) and value['en'].strip()
    assert isinstance(value['hi'], str) and re.search('[\u0900-\u097f]', value['hi'])


def walk(value):
    if isinstance(value, list):
        for item in value:
            walk(item)
    elif isinstance(value, dict):
        if 'productionApproved' in value:
            assert value['productionApproved'] is False, 'Draft accidentally approved'
        if 'status' in value and value['status'] in statuses:
            assert value.get('productionApproved') is False, 'Missing draft publication gate'
            assert value.get('requiresOwnerApproval') is True, 'Missing owner approval gate'
            assert value.get('lastVerificationDate') is None, 'Invented verification date'
            assert value.get('releaseChecks'), 'Untracked verification requirement'
        for key, child in value.items():
            if key in {'source', 'sources', 'unmappedFacebookSources', 'socialSourceRefs'}:
                refs = child if isinstance(child, list) else [child]
                for ref in refs:
                    if isinstance(ref, str) and ref.startswith('SRC-'):
                        assert ref in source_ids, f'Unknown source {ref}'
            if key == 'releaseChecks':
                assert child and set(child) <= set(release_ids), f'Untracked release checks {child}'
            walk(child)


for name, data in documents.items():
    assert data['schemaVersion'] == 1
    assert data['publicationState'] == 'INTERNAL_DRAFT'
    walk(data)

master = documents['master-information.json']
for group in ('hospital', 'doctor'):
    for key, item in master[group].items():
        assert {'value', 'status', 'sources', 'lastVerificationDate', 'requiresOwnerApproval', 'productionApproved', 'releaseChecks', 'notes'} <= set(item), f'Incomplete field: {group}.{key}'
        assert item['sources'] and set(item['sources']) <= set(source_ids)

assert master['hospital']['officialName']['value'] == 'RAJNISH MEMORIAL HOSPITAL'
assert master['hospital']['hindiName']['value'] == 'रजनीश मेमोरियल हॉस्पिटल'
assert master['doctor']['displayName']['value'] == 'Dr. Ambedkar Ranjan'
for key in ('medicalRegistrationNumber', 'registrationCouncil', 'currentSpecialties', 'operationalDoctorId', 'photograph'):
    assert master['doctor'][key]['value'] is None, f'Unexpected unverified doctor data: {key}'
assert master['doctor']['qualifications']['status'] == 'SOURCE_DOCUMENTED'
assert master['doctor']['qualifications']['documentaryVerificationStatus'] == 'PENDING_VERIFICATION'
phase3 = documents['asset-manifest.json'].get('phase3Changes')
if phase3:
    assert master['hospital']['consultationFee']['status'] == 'CONFLICTING_INFORMATION'
    assert master['hospital']['consultationFee']['value']['amount'] == 600
    assert master['hospital']['primaryPhone']['value'] == master['hospital']['whatsapp']['value'] == '+917870596004'
    assert master['hospital']['emergencyAvailability']['productionApproved'] is False
else:
    assert master['hospital']['consultationFee']['status'] == 'SAMPLE'
    assert master['hospital']['emergencyAvailability']['value'] is None

media = documents['media-inventory.json']
stories = media['stories']
expected = {'migraine-awareness-akashvani-2025', 'free-health-checkup-camp-2023', 'dr-ambedkar-ranjan-media-coverage-2022', 'sasaram-prison-health-camp-coverage-2023'}
assert len(stories) == len(expected) and {s['id'] for s in stories} == expected
assert len({s['slug'] for s in stories}) == len(stories), 'Duplicate story slug'
assets = documents['asset-manifest.json']['assets']
asset_ids = {a['id'] for a in assets}
assert len(asset_ids) == len(assets), 'Duplicate asset IDs'
video_ids = []
for story in stories:
    assert story['id'] == story['slug']
    assert story['associatedDoctor'] == master['doctorId']
    assert story['sources'] and set(story['sources']) <= set(source_ids)
    assert set(story['assetRefs']) <= asset_ids
    assert story['suggestedThumbnail'] in story['assetRefs']
    assert story['publicationPermissionStatus'] == 'PENDING_VERIFICATION'
    if 'preparedAssetRefs' in story:
        assert set(story['preparedAssetRefs']) <= asset_ids
        assert len(story['preparedAssetRefs']) == len(set(story['preparedAssetRefs']))
    for key in ('title', 'shortSummary', 'editorialSummary', 'alternativeText', 'seoTitle', 'seoDescription'):
        bilingual(story[key])
    if 'video' in story:
        video_ids.append(story['video']['id'])
        assert story['video']['publicationDate'] is None, 'Unverified upload date'
    for video in story.get('additionalVideos', []):
        video_ids.append(video['id'])
        assert video['publicationDate'] is None and video['durationSeconds'] is None
assert len(set(video_ids)) == len(video_ids), 'Duplicated video story'
radio = next(s for s in stories if s['id'] == 'migraine-awareness-akashvani-2025')
assert radio['recordingUrl'] is None and radio['transcript'] is None and radio['broadcastOccurred'] is None
assert radio['publicationDate'] is None and radio['dateEvidence']['printedDate'] is None, 'Undated image assigned a printed date'
assert radio['ownerReportedAnnouncementDate'] == '2025-06-16'
assert radio['scheduledBroadcast']['status'] == 'OWNER_PROVIDED'
camp = next(s for s in stories if s['id'] == 'free-health-checkup-camp-2023')
assert camp['eventTimings']['start'] == '09:00' and camp['eventTimings']['end'] == '17:00'
assert camp['venue']['source'] == 'SRC-NEWS-2023'
prison = next(s for s in stories if s['id'] == 'sasaram-prison-health-camp-coverage-2023')
assert prison['status'] == 'CONFLICTING_INFORMATION' and prison['eventDate'] is None
assert len(prison['reportedHeadcounts']) == 2 and not prison['hospitalOrganizerConfirmed']
for item in media['timeline']:
    assert item['storyRef'] in expected
    bilingual(item['description'])

content = documents['bilingual-content.json']
assert set(content['pages']) == {'home', 'about', 'doctor', 'media', 'contact'}
for page in content['pages'].values():
    for key in ('seoTitle', 'metaDescription', 'heading'):
        bilingual(page[key])
    for block in page['blocks'].values():
        if 'masterFieldRef' in block:
            group, key = block['masterFieldRef'].split('.')
            target = master[group][key]['value']
            assert 'en' in target and 'hi' in target
        elif 'mediaInventoryRef' in block:
            assert block['mediaInventoryRef'] == 'media-inventory.json#/stories'
        else:
            bilingual(block)

# Resolve the small reference vocabulary used by this phase instead of duplicating data.
for group in ('hospital', 'doctor'):
    for item in master[group].values():
        value = item['value']
        if not isinstance(value, dict):
            continue
        if 'fieldRef' in value:
            target_group, key = value['fieldRef'].split('.')
            assert key in master[target_group]
        if 'contentRef' in value:
            filename, pointer = value['contentRef'].split('#')
            target = documents[filename]
            for part in pointer.strip('/').split('/'):
                target = target[part]
            bilingual(target)
        if 'storyRefs' in value:
            assert set(value['storyRefs']) <= expected

local_count = missing_count = conversation_count = 0
for asset in assets:
    bilingual(asset['alternativeText'])
    assert asset['source'] in source_ids
    assert not asset['suitableForPublicPublication']
    if asset['storyRef']:
        assert asset['storyRef'] in expected
    if asset['path']:
        p = ROOT / asset['path']
        assert p.is_file(), f'Missing inventoried file: {p}'
        assert p.stat().st_size == asset['bytes']
        assert hashlib.sha256(p.read_bytes()).hexdigest() == asset['sha256'], f'Asset changed: {p}'
        assert asset['dimensions']['width'] is not None
        for duplicate in asset.get('duplicateRuntimePaths', []):
            duplicate_path = ROOT / duplicate
            assert duplicate_path.is_file(), f'Missing runtime copy: {duplicate}'
            assert hashlib.sha256(duplicate_path.read_bytes()).hexdigest() == asset['sha256'], f'Runtime copy differs: {duplicate}'
        local_count += 1
    else:
        assert asset['originalFilename'] is None and asset['dimensions']['width'] is None
        if asset['availability'] == 'CONVERSATION_IMAGE_VISUALLY_INSPECTED':
            conversation_count += 1
        else:
            missing_count += 1

originals = [a for a in assets if a['availability'] == 'LOCAL_ORIGINAL_VISUALLY_INSPECTED']
assert len(originals) == 5, 'Supplied originals not fully inventoried'
assert {p.name for p in (CONTENT/'evidence').iterdir()} == {a['originalFilename'] for a in originals}
for asset in originals:
    assert asset['path'].startswith('docs/website-content/evidence/'), 'Evidence must remain outside public assets'
    assert asset['status'] == 'SOURCE_DOCUMENTED' and asset['copyrightPermissionStatus'] == 'PENDING_VERIFICATION'
assert 'kOm5uUPhwv4' in video_ids and len(video_ids) == 3

phase2 = documents['asset-manifest.json'].get('phase2Preparation')
if phase2:
    from PIL import Image, ImageChops

    def object_digest(value):
        return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode('utf-8')).hexdigest()

    baseline = phase2['baseline']
    asset_map = {a['id']: a for a in assets}
    prepared = [a for a in assets if a.get('preparedInPhase') == 2]
    assert len(prepared) == phase2['preparedAssetCount'] == 31
    master_hash = hashlib.sha256((CONTENT/'master-information.json').read_bytes()).hexdigest()
    if phase3:
        amendment = phase3['masterAmendment']
        assert amendment['previousFileSha256'] == baseline['masterFileSha256'], 'Historical baseline altered'
        assert master_hash == amendment['currentFileSha256'], 'Unrecorded master amendment'
        changes = {c['field']:c for c in amendment['changes']}
        for group in ('hospital','doctor'):
            for field,value in master[group].items():
                key=group+'.'+field
                if key in changes:
                    assert object_digest(value) == changes[key]['currentFieldSha256']
                    assert changes[key]['previousFieldSha256'] == amendment['previousFieldDigests'][key]
                    assert set(changes[key]['sources']) <= set(source_ids)
                else:
                    assert object_digest(value) == amendment['previousFieldDigests'][key], 'Unapproved field changed'
        new_originals = [asset_map[aid] for aid in phase3['addedSourceAssetIds']]
        assert len(new_originals) == 3
        for asset in new_originals:
            assert asset['addedInPhase']==3 and asset['path'].startswith('docs/website-content/identity-evidence/')
            assert asset['productionApproved'] is False
    else:
        assert master_hash == baseline['masterFileSha256']
    assert hashlib.sha256((CONTENT/'bilingual-content.json').read_bytes()).hexdigest() == baseline['bilingualFileSha256']
    assert object_digest(media['timeline']) == baseline['timelineDigest']
    assert len(baseline['originalRecordDigests']) == baseline['assetRecords'] == 69
    assert len([a for a in assets if a.get('preparedInPhase') != 2 and a.get('addedInPhase') != 3]) == 69
    for aid, saved_digest in baseline['originalRecordDigests'].items():
        assert object_digest(asset_map[aid]) == saved_digest, f'Original metadata changed: {aid}'
    for story in stories:
        original_story = {k: v for k, v in story.items() if k != 'preparedAssetRefs'}
        assert object_digest(original_story) == baseline['storyDigests'][story['id']], 'Phase 1 story changed'
        assert set(story['preparedAssetRefs']) == {a['id'] for a in prepared if a['storyRef'] == story['id']}
    for asset in prepared:
        path = ROOT / asset['path']
        assert path.resolve().is_relative_to((CONTENT/'prepared-media').resolve()), 'Unapproved media outside internal directory'
        parent = asset_map[asset['sourceAssetId']]
        assert parent.get('preparedInPhase') != 2, 'Derivative source must be a canonical original/requirement'
        assert asset['originalSha256'] == parent['sha256'] and asset['originalFilename'] == parent['originalFilename']
        assert asset['before'] == {'width':parent['dimensions']['width'], 'height':parent['dimensions']['height'], 'bytes':parent['bytes']}
        assert asset['storyRef'] == parent['storyRef']
        assert asset['copyrightPermissionStatus'] == 'PENDING_VERIFICATION'
        with Image.open(path) as im:
            im.load()
            assert im.size == (asset['dimensions']['width'], asset['dimensions']['height'])
            assert len(im.getexif()) == 0 and not {'exif', 'xmp', 'icc_profile'} & set(im.info), 'Sensitive metadata copied'
            if asset['variant'] == 'viewer':
                with Image.open(ROOT/parent['path']) as source:
                    assert source.size == im.size, 'Viewer resolution/aspect changed'
                    assert ImageChops.difference(im.convert('RGB'), source.convert('RGB')).getbbox() is None, 'Viewer text/people/pixels altered'
            elif asset['variant'] == 'source-review-thumbnail':
                box=asset['sourceDisplayBox']
                with Image.open(ROOT/parent['path']) as source:
                    assert box['width'] <= source.width and box['height'] <= source.height, 'Source image upscaled'
                    assert abs(box['width']/source.width-box['height']/source.height) < 0.004, 'Source stretched'
                    assert box['left'] >= 0 and box['top'] >= 0
                    assert box['left']+box['width'] <= im.width and box['top']+box['height'] <= im.height
                    expected_image = source.convert('RGB').resize((box['width'],box['height']),Image.Resampling.LANCZOS)
                    displayed = im.crop((box['left'],box['top'],box['left']+box['width'],box['top']+box['height']))
                    assert ImageChops.difference(displayed.convert('RGB'),expected_image).getbbox() is None, 'Source crop/content altered'
            else:
                assert asset['status'] == 'SAMPLE' and asset['replacementRequired'] and asset['replacementRequirement']
                assert asset['sourcePixelsUsed'] is False and asset['bytes'] < 250*1024
    # No new/changed runtime image assets, even if renamed, since preparation started.
    runtime_paths = {p.relative_to(ROOT).as_posix() for app in ('website','portal')
                     for p in (ROOT/f'apps/{app}/public').rglob('*')
                     if p.is_file() and p.suffix.lower() in {'.svg','.png','.webp','.jpg','.jpeg','.ico','.avif'}}
    assert runtime_paths == set(baseline['runtimeImageHashes']), 'Runtime image inventory changed'
    for path, checksum in baseline['runtimeImageHashes'].items():
        assert hashlib.sha256((ROOT/path).read_bytes()).hexdigest() == checksum, 'Runtime image changed'
    assert {v['videoId'] for v in media['videoPreparation']} == set(video_ids)
    for video in media['videoPreparation']:
        assert video['futurePrivacyEnhancedEmbedUrl'] == 'https://www.youtube-nocookie.com/embed/'+video['videoId']
        assert video['fallbackWatchUrl'] == 'https://www.youtube.com/watch?v='+video['videoId']
        assert video['embeddingAvailability'] is None and video['verifiedPublicationDate'] is None
        assert video['independentlyVerifiedTitle'] is None and video['officialThumbnailUrl'] is None
        assert asset_map[video['fallbackPosterAssetId']]['variant'] == 'video-poster'
        for ref_key in ('sourceMetadataRef', 'sourceReportedTitleRef'):
            target = media
            for part in video[ref_key].split('#/')[1].split('/'):
                target = target[int(part)] if isinstance(target,list) else target[part]
            assert target
    sheet=phase2['contactSheet']
    assert hashlib.sha256((ROOT/sheet['path']).read_bytes()).hexdigest() == sheet['sha256']
    catalogue_path = CONTENT/'asset-review-catalogue.html'
    assert catalogue_path.is_file()
    from html.parser import HTMLParser

    class CatalogueLinks(HTMLParser):
        def handle_starttag(self, tag, attrs):
            assert tag not in {'script','iframe','audio','video','form'}, 'Active external media/review workflow introduced'
            for key, value in attrs:
                if key in {'href','src'}:
                    assert '://' not in value and not value.startswith('//'), 'Remote catalogue resource/link'
                    target=(CONTENT/value).resolve()
                    assert target.is_relative_to(CONTENT.resolve()) and target.is_file(), f'Broken catalogue target: {value}'

    CatalogueLinks().feed(catalogue_path.read_text(encoding='utf-8'))
    assert (CONTENT/'phase-2-summary.md').is_file()
    assert not sheet['productionApproved'] and sheet['containsSensitiveEvidence']
    prepared_paths={a['path'] for a in prepared} | {sheet['path']}
    assert {p.relative_to(ROOT).as_posix() for p in (CONTENT/'prepared-media').rglob('*') if p.is_file()} == prepared_paths, 'Untracked prepared file'
    print(f'PASS Phase 2: {len(prepared)} derivatives; all 5 viewers preserve exact decoded pixels; '
          'source contain fits, EXIF stripping, 69 original records, historical master baseline with explicit amendments, bilingual facts, timeline, '
          'canonical story data and 67 runtime images preserved; 3 inert video metadata records validated.')

print(f'PASS: {len(documents)} JSON files; {len(master["hospital"])} hospital fields; {len(master["doctor"])} doctor fields; '
      f'{len(stories)} unique bilingual stories; {len(content["pages"])} bilingual pages; '
      f'{len(media["timeline"])} timeline entries; {len(source_ids)} source IDs; {len(release_ids)} release checks; '
      f'{local_count} local asset records verified by hash (including {len(originals)} supplied originals); '
      f'{conversation_count} inspected inline screenshots; {missing_count} missing/remote asset requirements. '
      'All records remain internal drafts; references and release-check coverage pass.')
