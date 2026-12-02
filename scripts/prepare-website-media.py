"""Offline Phase 2 preparation. Requires the already-available Pillow; no runtime imports.

Keeps original/source records immutable. Only writes prepared-media, the local review
catalogue, and additive preparation metadata in the two existing content manifests.
"""

import hashlib
import html
import json
from collections import defaultdict
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, __version__ as PILLOW_VERSION

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / 'docs/website-content'
PREPARED = CONTENT / 'prepared-media'
DATE = '2026-12-01'
NAVY, TEAL, WHITE, MINT, SLATE = '#0A3054', '#028E91', '#FFFFFF', '#D9F0F0', '#33485A'


def read(name):
    return json.loads((CONTENT / name).read_text(encoding='utf-8'))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def object_digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode('utf-8')).hexdigest()


def write(name, value):
    (CONTENT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def bi(en, hi):
    return {'en': en, 'hi': hi}


manifest, media = read('asset-manifest.json'), read('media-inventory.json')
original_records = [a for a in manifest['assets'] if a.get('preparedInPhase') != 2]
by_id = {a['id']: a for a in original_records}
stories = {s['id']: s for s in media['stories']}
assert len(original_records) == 69 and len(stories) == 4
assert len(read('master-information.json')['hospital']) == 43
assert len(read('master-information.json')['doctor']) == 21 and len(media['timeline']) == 6

public_images = sorted(p for app in ('website', 'portal')
                       for p in (ROOT / f'apps/{app}/public').rglob('*')
                       if p.is_file() and p.suffix.lower() in {'.svg', '.png', '.webp', '.jpg', '.jpeg', '.ico', '.avif'})
baseline = manifest.get('phase2Preparation', {}).get('baseline') or {
    'hospitalFields': 43, 'doctorFields': 21, 'stories': 4, 'timelineEntries': 6,
    'sourceReferences': 27, 'releaseItems': 43, 'assetRecords': 69,
    'localAssetRecords': 58, 'originalJpegs': 5, 'inlineScreenshots': 3, 'missingOrRemote': 8,
    'originalRecordDigests': {a['id']: object_digest(a) for a in original_records},
    'storyDigests': {s['id']: object_digest({k: v for k, v in s.items() if k != 'preparedAssetRefs'}) for s in media['stories']},
    'timelineDigest': object_digest(media['timeline']),
    'masterFileSha256': digest(CONTENT / 'master-information.json'),
    'bilingualFileSha256': digest(CONTENT / 'bilingual-content.json'),
    'runtimeImageHashes': {p.relative_to(ROOT).as_posix(): digest(p) for p in public_images},
}
for a in original_records:
    assert baseline['originalRecordDigests'][a['id']] == object_digest(a), 'Source metadata changed; review before regenerating'
    if a['path']:
        assert digest(ROOT / a['path']) == a['sha256'], 'Original file changed; refusing preparation'

font_regular = next((p for p in [Path('C:/Windows/Fonts/arial.ttf'), Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')] if p.is_file()), None)
font_bold = next((p for p in [Path('C:/Windows/Fonts/arialbd.ttf'), Path('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')] if p.is_file()), None)
assert font_regular and font_bold, 'Arial or DejaVu fonts required for original neutral graphics'


def font(size, bold=False):
    return ImageFont.truetype(str(font_bold if bold else font_regular), size)


def wrap(draw, text, face, max_width):
    result, current = [], ''
    for word in text.split():
        trial = (current + ' ' + word).strip()
        if current and draw.textlength(trial, font=face) > max_width:
            result.append(current)
            current = word
        else:
            current = trial
    return result + [current]


def graphic(size, title, detail, icon='news', label='MEDIA REFERENCE', footer='Original media withheld pending review'):
    """Code-drawn graphic with no source pixels, logo replica, face or building."""
    w, h = size
    # Draw at the actual target resolution. No source photograph is enlarged.
    unit = w / 800
    tall = h / w > 1
    im = Image.new('RGB', size, NAVY)
    d = ImageDraw.Draw(im)
    margin = round(44 * unit)
    d.rectangle((0, 0, w, round(10 * unit)), fill=TEAL)
    d.text((margin, round(34 * unit)), 'RM Hospital', font=font(round(23 * unit), True), fill=WHITE)
    d.text((margin, round(79 * unit)), 'DEVELOPMENT PREVIEW', font=font(round(14 * unit), True), fill=MINT)
    cy = round((220 if not tall else 400) * unit)
    cx = round(695 * unit)
    if tall:
        cx = w // 2
    r = round(58 * unit)
    d.rounded_rectangle((cx-r, cy-r, cx+r, cy+r), radius=round(18*unit), fill='#124467', outline='#42728D', width=max(1,round(unit)))
    lw = max(2, round(4 * unit))
    if icon == 'radio':
        for i, height in enumerate([14, 30, 44, 25, 39, 18]):
            x = cx + round((i * 13 - 32) * unit)
            hh = round(height * unit)
            d.line((x, cy-hh, x, cy+hh), fill=MINT, width=lw)
    elif icon == 'community':
        d.line((cx-round(27*unit),cy,cx+round(27*unit),cy),fill=MINT,width=lw)
        d.line((cx,cy-round(27*unit),cx,cy+round(27*unit)),fill=MINT,width=lw)
        d.arc((cx-r+12*unit,cy-r+12*unit,cx+r-12*unit,cy+r-12*unit),15,165,fill=TEAL,width=lw)
    else:
        x1,y1,x2,y2=cx-round(30*unit),cy-round(36*unit),cx+round(30*unit),cy+round(36*unit)
        d.rectangle((x1,y1,x2,y2),outline=MINT,width=lw)
        for offset in [-18,-3,12,27]:
            y=cy+round(offset*unit)
            d.line((x1+10*unit,y,x2-10*unit,y),fill=MINT,width=max(1,lw//2))
    title_y=round((139 if not tall else 550)*unit)
    text_width=round((535 if not tall else 700)*unit)
    title_font=font(round((36 if not tall else 39)*unit),True)
    for line in wrap(d,title,title_font,text_width):
        d.text((margin,title_y),line,font=title_font,fill=WHITE)
        title_y += round(44*unit)
    detail_y=max(title_y+round(12*unit),round((290 if not tall else 725)*unit))
    for line in wrap(d,detail,font(round(18*unit)),text_width):
        d.text((margin,detail_y),line,font=font(round(18*unit)),fill=MINT)
        detail_y+=round(24*unit)
    footer_y=h-round(71*unit)
    assert detail_y < footer_y-4*unit, f'Text overflow in {title} at {size}'
    d.line((margin,footer_y-round(14*unit),w-margin,footer_y-round(14*unit)),fill='#42728D',width=max(1,round(unit)))
    d.text((margin,footer_y),label,font=font(round(13*unit),True),fill=MINT)
    d.text((margin,footer_y+round(23*unit)),footer,font=font(round(13*unit)),fill=WHITE)
    return im


prepared = []


def save_record(aid, parent_id, folder, filename, im, variant, alt, placement, operations,
                placeholder=False, pixels_used=False, publisher=None, extra_checks=(), quality=88):
    path = PREPARED / folder / filename
    path.parent.mkdir(parents=True, exist_ok=True)
    # All generated images are fresh RGB canvases: no copied EXIF, XMP, ICC or GPS.
    clean = Image.new('RGB', im.size)
    clean.paste(im.convert('RGB'))
    if pixels_used:
        clean.save(path, 'WEBP', lossless=True, method=6, exact=True)
    else:
        clean.save(path, 'WEBP', quality=quality, method=6)
    parent = by_id[parent_id]
    rec = {
        'id': aid, 'preparedInPhase': 2, 'sourceAssetId': parent_id,
        'source': 'SRC-DEV' if placeholder else parent['source'], 'storyRef': parent['storyRef'],
        'originalFilename': parent['originalFilename'], 'originalSha256': parent['sha256'],
        'originalPath': parent['path'], 'sourcePixelsUsed': pixels_used,
        'path': path.relative_to(ROOT).as_posix(), 'fileType': 'webp', 'variant': variant,
        'dimensions': {'width': clean.width, 'height': clean.height, 'svgViewBox': None},
        'bytes': path.stat().st_size, 'sha256': digest(path),
        'before': {'width': parent['dimensions']['width'], 'height': parent['dimensions']['height'], 'bytes': parent['bytes']},
        'availability': 'LOCAL_METADATA_INSPECTED', 'category': 'Development placeholder' if placeholder else 'Prepared source derivative',
        'publisher': publisher, 'originalSourceUrls': [parent['remoteUrl']] if parent.get('remoteUrl') else [],
        'relatedStoryUrls': stories[parent['storyRef']]['originalSourceUrls'] if parent['storyRef'] else [],
        'alternativeText': alt, 'intendedPlacement': placement, 'processingOperations': operations,
        'croppingRequired': 'NONE_APPLIED; FULL_SOURCE_RETAINED' if pixels_used else 'NOT_APPLICABLE_ORIGINAL_GRAPHIC',
        'optimizationRequired': 'PREPARED_FOR_REVIEW',
        'identifiablePatients': parent['identifiablePatients'] if pixels_used else 'NONE; NO_PEOPLE_OR_SOURCE_PIXELS',
        'privacyReview': source_privacy[parent_id] if pixels_used else {'people': 'none', 'minors': 'none', 'medicalRecords': 'none', 'contactDetails': 'none', 'restriction': 'Original neutral graphic only; no photographic or institutional endorsement claim.'},
        'copyrightPermissionStatus': 'PENDING_VERIFICATION', 'status': 'SAMPLE' if placeholder else 'SOURCE_DOCUMENTED',
        'lastVerificationDate': None, 'sourceReviewedOn': DATE, 'requiresOwnerApproval': True,
        'productionApproved': False, 'suitableForPublicPublication': False,
        'releaseChecks': sorted(set(parent['releaseChecks'] + list(extra_checks) + ['RM-PR-033'])),
        'replacementRequired': placeholder, 'replacementRequirement': 'Replace with confirmed permission-cleared source or explicitly approve original neutral artwork for the intended use; this file remains development-only.' if placeholder else 'Rights/privacy approval required before deriving a public asset.',
        'qualityLimitations': 'Neutral development graphic, not a photograph or official broadcaster/video thumbnail.' if placeholder else 'Native source limit retained; no word reconstruction, sharpened text invention or claim of new resolution. Small card is an overview, not a reading substitute.',
        'notes': 'Internal review only. No public path, CMS mutation or storage upload. Metadata/encoding completion is not publication approval.',
    }
    prepared.append(rec)
    return rec


source_privacy = {
    'asset-profile-clipping': {'people': 'Recognizable interviewees and people at historical entrance; patient status not assumed.', 'minors': 'No clearly identifiable minor established; uncertain small background figures require owner review.', 'medicalRecords': 'No readable patient record identified; fine background details are not cleared.', 'contactDetails': 'Hospital/doctor names and historical signage; no contact number adopted.', 'restriction': 'Publisher rights and depicted-person/privacy review pending; never an official portrait source without approval.'},
    'asset-camp-clipping': {'people': 'Doctor portrait and memorial portrait visible.', 'minors': 'No clearly identifiable minor established.', 'medicalRecords': 'No readable individual medical record identified.', 'contactDetails': 'Small poster contains personal phone/contact digits and collaborator names; preserve internally, do not activate or adopt.', 'restriction': 'Rights, portrait authorization and contact/privacy review required; do not extract an official doctor portrait.'},
    'asset-radio-announcement': {'people': 'Two named conversation participants depicted.', 'minors': 'No apparent minor identified.', 'medicalRecords': 'No readable medical record identified.', 'contactDetails': 'Programme/participant names only; no calendar date visible.', 'restriction': 'Broadcaster/depicted-person permission pending; no claim of audio availability, airing or endorsement.'},
    'asset-prison-bhaskar-clipping': {'people': 'Recognizable clinicians and individuals in a prison healthcare context; some may be people in custody.', 'minors': 'Age cannot be established for all figures; no minor identity inference.', 'medicalRecords': 'Paperwork visible in scene; no readable personal record identified, not cleared.', 'contactDetails': 'Published participant names; no operational identities created.', 'restriction': 'Internal only: copyright, consent/privacy and prison/institutional authorization pending. No source pixels in general development cards.'},
    'asset-prison-undated-clipping': {'people': 'Recognizable people in prison healthcare setting; identities/status must not be inferred.', 'minors': 'Age cannot be reliably established.', 'medicalRecords': 'Paperwork visible; low resolution prevents complete confidentiality inspection.', 'contactDetails': 'Blurred text may contain names; no adoption of unreadable information.', 'restriction': 'Internal only: permissions, clearer original, publication date/publisher and event matching needed. No public derivative approved.'},
}

specs = [
    ('dr-ambedkar-ranjan-media-coverage-2022', 'asset-profile-clipping', '2022-hospital-coverage', 'Hospital and doctor coverage', '26 December 2022 | Bihar Darshan News', 'news', 'Bihar Darshan News'),
    ('free-health-checkup-camp-2023', 'asset-camp-clipping', '2023-memorial-health-camp', 'Memorial health camp', '26 March 2023 | historical announcement', 'community', 'Bihar Darshan News'),
    ('sasaram-prison-health-camp-coverage-2023', 'asset-prison-bhaskar-clipping', '2023-prison-health-camp', 'Prison health camp coverage', 'Coverage: 7 July 2023 | details under review', 'community', 'Dainik Bhaskar; second source unknown'),
    ('migraine-awareness-akashvani-2025', 'asset-radio-announcement', '2025-akashvani-migraine', 'Migraine awareness announcement', 'Akashvani Sasaram | calendar date unconfirmed', 'radio', 'Prasar Bharati - Akashvani Sasaram'),
]

# Full-clipping viewers are lossless decoded-pixel copies at native resolution.
# Retaining borders/masthead avoids accidentally losing dates, text or attribution.
for story, parent_id, folder, title, detail, icon, publisher in specs:
    parents = [parent_id] + (['asset-prison-undated-clipping'] if 'prison' in story else [])
    for parent_id in parents:
        parent = by_id[parent_id]
        source_publisher = ('Publisher unknown; masthead absent' if parent_id.endswith('undated-clipping')
                            else 'Dainik Bhaskar' if 'prison' in story else publisher)
        source_alt = (bi('Dainik Bhaskar coverage dated 7 July 2023 about a Sasaram prison medical camp',
                         '7 जुलाई 2023 की दैनिक भास्कर की सासाराम मंडल कारा के चिकित्सा शिविर की रिपोर्ट')
                      if parent_id == 'asset-prison-bhaskar-clipping' else
                      bi('Undated newspaper clipping about a Sasaram prison medical camp; publisher unconfirmed',
                         'सासाराम मंडल कारा के चिकित्सा शिविर की बिना तारीख वाली कतरन; प्रकाशन की पुष्टि बाकी')
                      if parent_id == 'asset-prison-undated-clipping' else parent['alternativeText'])
        with Image.open(ROOT / parent['path']) as source_image:
            assert source_image.getexif().get(274, 1) == 1, 'Unexpected orientation; review before processing'
            source = source_image.convert('RGB')
        suffix = 'undated' if parent_id.endswith('undated-clipping') else 'dated' if 'prison' in story else 'source'
        viewer = save_record(f'media-{folder}-{suffix}-viewer', parent_id, folder, suffix+'-viewer.webp', source,
                             'viewer', source_alt, 'Future full-clipping/announcement viewer; internal approval preview only',
                             ['Decode original RGB pixels', 'Preserve full frame, publisher, dates and all content at native dimensions', 'Fresh image strips metadata', 'Lossless WebP encoding; no resize, rotation, tonal change or sharpening'],
                             pixels_used=True, publisher=source_publisher, extra_checks=['RM-PR-028'])
        canvas = Image.new('RGB', (800, 450), '#F2F8FA')
        draw = ImageDraw.Draw(canvas)
        scale = min(1, 720/source.width, 350/source.height)
        display_size = (round(source.width*scale), round(source.height*scale))
        fitted = source.resize(display_size, Image.Resampling.LANCZOS) if display_size != source.size else source
        left, top = (800-fitted.width)//2, 52+(350-fitted.height)//2
        canvas.paste(fitted, (left, top))
        draw.text((24, 15), 'INTERNAL SOURCE REVIEW - PERMISSION PENDING', font=font(15,True),fill=NAVY)
        draw.text((24, 419), 'Full clipping retained | source resolution limits apply',font=font(14),fill=SLATE)
        contained=save_record(f'media-{folder}-{suffix}-contain', parent_id, folder, suffix+'-contain-800.webp', canvas,
                             'source-review-thumbnail', source_alt, 'Internal catalogue overview; future archive thumbnail only after rights/privacy approval',
                             ['Uniform contain fit; no cropping or stretching', 'Downsample only with Lanczos when needed', 'Add frame labels outside the source image', 'Strip metadata; lossless WebP'],
                             pixels_used=True,publisher=source_publisher,extra_checks=['RM-PR-028'])
        contained['sourceDisplayBox']={'left':left,'top':top,'width':fitted.width,'height':fitted.height}
        contained['sourceScale'] = scale
    # Actual proposed development cards use original neutral artwork, never faces/text scans.
    parent_id = next(spec[1] for spec in specs if spec[0] == story)
    for variant,size in [('card',(800,450)),('card-mobile',(400,225)),('social',(1200,630))]:
        save_record(f'media-{folder}-{variant}',parent_id,folder,f'neutral-{variant}-{size[0]}.webp',
                    graphic(size,title,detail,icon),variant,
                    bi('Development graphic for '+title.lower()+'; original media withheld', stories[story]['title']['hi']+' के लिए तटस्थ विकास चित्र; मूल मीडिया की अनुमति बाकी है'),
                    'Proposed home/archive/detail '+variant+'; internal development only',
                    ['Draw original neutral text/line-art canvas with existing navy/teal/white palette and Arial', 'No source pixels, people, broadcaster logos, endorsements or attendance figures', 'Strip metadata; WebP quality 88'],
                    placeholder=True,publisher=publisher,extra_checks=['RM-PR-042'])

video_sources = [('J6gssk8mtfc','asset-profile-video',specs[0]),('1f6AQOg5doI','asset-camp-video',specs[1]),('kOm5uUPhwv4','asset-camp-announcement-video',specs[1])]
video_preparations=[]
for video_id,parent_id,spec in video_sources:
    story,_,folder,title,detail,icon,publisher=spec
    rec=save_record('media-video-'+video_id.lower()+'-poster',parent_id,folder,'video-'+video_id+'-poster-1280.webp',
                    graphic((1280,720),title,'Video reference: '+video_id,icon,label='VIDEO POSTER PLACEHOLDER',footer='Video and embedding availability unverified'),
                    'video-poster',bi('Neutral development poster for video reference '+video_id,stories[story]['title']['hi']+' के वीडियो के लिए तटस्थ विकास पोस्टर; अनुमति और उपलब्धता की पुष्टि बाकी'),
                    'Future privacy-enhanced video poster; no active player',
                    ['Original neutral graphic, no remote thumbnail copied', 'No video or transcript download', 'Strip metadata; WebP quality 88'],
                    placeholder=True,publisher=publisher,extra_checks=['RM-PR-026','RM-PR-042'])
    base='/stories/'+str(list(stories).index(story))
    ref=base+('/additionalVideos/0' if video_id=='kOm5uUPhwv4' else '/video')
    original=stories[story]['additionalVideos'][0] if video_id=='kOm5uUPhwv4' else stories[story]['video']
    video_preparations.append({
        'videoId':video_id,'storyRef':story,'sourceMetadataRef':'media-inventory.json#'+ref,
        'sourceReportedTitleRef':'media-inventory.json#'+ref+'/titleHi',
        'independentlyVerifiedTitle':None,'publisherAsReported':'Bihar Darshan News','publisherVerification':'PENDING_VERIFICATION',
        'watchUrl':original['url'],'fallbackWatchUrl':original['url'],
        'futurePrivacyEnhancedEmbedUrl':'https://www.youtube-nocookie.com/embed/'+video_id,
        'durationSeconds':original['durationSeconds'],
        'durationSource':'SRC-OWNER; prior screenshot description only, not independently verified' if original['durationSeconds'] else 'NOT_AVAILABLE',
        'verifiedPublicationDate':None,'thumbnailAvailability':'No official thumbnail retrieved; neutral local development fallback only',
        'officialThumbnailUrl':None,'embeddingAvailability':None,'fallbackPosterAssetId':rec['id'],
        'externalCheck':{'accessedOn':DATE,'watchResult':'Online fetch throttled','oembedUrl':'https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D'+video_id+'&format=json','oembedResult':'Online fetch throttled'},
        'status':'PENDING_VERIFICATION','lastVerificationDate':None,'requiresOwnerApproval':True,'productionApproved':False,
        'publicationPermissionStatus':'PENDING_VERIFICATION','releaseChecks':['RM-PR-026','RM-PR-033'],
        'notes':'Prepared URL formats are inert metadata, not proof of embeddability or permission. Do not show links/player in production before review.'})

placeholder_specs=[
    ('doctor-portrait','asset-doctor-portrait',(800,1000),'Doctor portrait pending','Authorized standalone photograph required','news','RM-PR-017'),
    ('hospital-exterior','asset-exterior',(800,450),'Hospital exterior pending','Genuine current entrance photograph required','news','RM-PR-024'),
    ('hospital-interior','asset-interior',(800,450),'Hospital interior pending','Genuine reception photograph required','news','RM-PR-024'),
    ('hospital-facilities','asset-facilities',(800,450),'Facility photographs pending','Current approved facility images required','news','RM-PR-024'),
    ('community-photograph','asset-camp-photos',(800,450),'Community photograph pending','Authorized standalone photograph required','community','RM-PR-028'),
    ('radio-recording','asset-radio-announcement',(800,450),'Radio recording unavailable','Artwork only - no recording or playback link','radio','RM-PR-029'),
]
for key,parent_id,size,title,detail,icon,check in placeholder_specs:
    hindi_titles = {
        'doctor-portrait': 'प्रमुख चिकित्सक की अधिकृत तस्वीर की प्रतीक्षा',
        'hospital-exterior': 'अस्पताल के वर्तमान बाहरी परिसर की वास्तविक तस्वीर की प्रतीक्षा',
        'hospital-interior': 'अस्पताल के वर्तमान आंतरिक परिसर की वास्तविक तस्वीर की प्रतीक्षा',
        'hospital-facilities': 'अस्पताल की पुष्ट सुविधाओं की वास्तविक तस्वीरों की प्रतीक्षा',
        'community-photograph': 'सामुदायिक स्वास्थ्य पहल की अधिकृत तस्वीर की प्रतीक्षा',
        'radio-recording': 'रेडियो रिकॉर्डिंग अनुपलब्ध; यह केवल अस्थायी चित्र है',
    }
    rec=save_record('placeholder-'+key,parent_id,'development-placeholders',key+'.webp',
                    graphic(size,title,detail,icon,label='TEMPORARY PLACEHOLDER',footer='No authentic photograph or recording supplied'),
                    'replacement-placeholder',bi(title+'; development placeholder, not an authentic photograph', hindi_titles[key]+'; अस्थायी विकास चित्र, वास्तविक फोटो नहीं'),
                    'Future '+key+' placement; internal development only',
                    ['Original abstract code-drawn graphic; no face, premises, equipment or fictional identity depicted','Strip metadata; WebP quality 88'],
                    placeholder=True,extra_checks=[check,'RM-PR-042'])

# Inspect pre-existing duplicate media without modifying any runtime assets.
groups=defaultdict(list)
for path in public_images:
    groups[digest(path)].append(path.relative_to(ROOT).as_posix())
exact=[{'sha256':key,'paths':paths,'assessment':'Intentional independently served brand copies' if all('/branding/' in p for p in paths) else 'Identical illustrative care-team file across separate apps; placement review required, not authentic hospital staff'} for key,paths in groups.items() if len(paths)>1]


def dhash(path):
    with Image.open(path) as im:
        im=im.convert('L').resize((9,8),Image.Resampling.LANCZOS)
        px=list(im.get_flattened_data())
        return sum((px[y*9+x]>px[y*9+x+1]) << (y*8+x) for y in range(8) for x in range(8))


photo_paths=sorted({p for p in public_images if '/images/' in p.as_posix()} | {ROOT/a['path'] for a in original_records if a['availability']=='LOCAL_ORIGINAL_VISUALLY_INSPECTED'})
photo_hashes=[(p,dhash(p)) for p in photo_paths]
candidates=[]
for i,(left,lh) in enumerate(photo_hashes):
    for right,rh in photo_hashes[i+1:]:
        distance=(lh^rh).bit_count()
        if distance<=4 and digest(left)!=digest(right):
            candidates.append({'left':left.relative_to(ROOT).as_posix(),'right':right.relative_to(ROOT).as_posix(),'dhashDistance':distance,'assessment':'Similarity lead only; requires visual comparison, never identity matching.'})

manifest['assets']=original_records+prepared
manifest['phase2Preparation']={
    'preparedOn':DATE,'baseline':baseline,'tool':'Offline Pillow '+PILLOW_VERSION+'; existing system Arial fonts',
    'operationsPolicy':'Deterministic encoding/contain only for source images. No AI, reconstruction, text alteration, people edits, crop, rotation, exposure or sharpening applied. All originals and pre-existing records immutable.',
    'publicationPolicy':'Every prepared asset remains outside public/ and storage. SAMPLE and permission-pending assets must not be integrated while RM-PR-033 showcase safeguard is unresolved. Local file review only; no server or remote preview.',
    'preparedAssetCount':len(prepared),'sourceViewerCount':5,'sourceContainCount':5,'neutralStoryVariants':12,'videoPosters':3,'missingSourcePlaceholders':6,
    'reviewCataloguePath':'docs/website-content/asset-review-catalogue.html',
    'photographRequirements':[
        {'category':category,'requirement':requirement,'placeholderAssetId':placeholder,'releaseChecks':checks,'status':'PENDING_VERIFICATION','lastVerificationDate':None,'requiresOwnerApproval':True,'productionApproved':False}
        for category,requirement,placeholder,checks in [
            ('Principal doctor','Authorized standalone portrait with identity and usage approval; never extract from newspaper/interview','placeholder-doctor-portrait',['RM-PR-017']),
            ('Exterior and signage','Current genuine exterior and correct entrance/signage, no historical-image substitution','placeholder-hospital-exterior',['RM-PR-002','RM-PR-024']),
            ('Reception','Current genuine reception without visitor/record exposure','placeholder-hospital-interior',['RM-PR-024','RM-PR-028']),
            ('OPD consultation room','Current room with no visible prescriptions, screens or patients unless specifically cleared','placeholder-hospital-interior',['RM-PR-024','RM-PR-028']),
            ('Waiting area','Current waiting/access arrangements; no implied room capacity','placeholder-hospital-interior',['RM-PR-024','RM-PR-028']),
            ('Patient care areas','Confirm existence and current clinical scope; no ICU/OT/emergency inference','placeholder-hospital-facilities',['RM-PR-018','RM-PR-024','RM-PR-028']),
            ('Equipment','Each depicted item must exist and have approved current service wording','placeholder-hospital-facilities',['RM-PR-024']),
            ('Accessibility','Confirm actual accessible entrance, route and facilities before depicting or claiming','placeholder-hospital-exterior',['RM-PR-024','RM-PR-039']),
            ('Staff','Actual consenting current staff; generated care-team is not an RM staff photograph','placeholder-hospital-facilities',['RM-PR-028','RM-PR-042']),
            ('Community activities','Standalone originals with provenance and person/institution permission; clippings not automatically reusable photos','placeholder-community-photograph',['RM-PR-028','RM-PR-043']),
        ]],
    'placementPlan':[
        {'placement':'Homepage hero','assetRef':'placeholder-hospital-exterior','decision':'Future unique current exterior/entrance image; no reuse as About hero'},
        {'placement':'About hero','assetRef':'placeholder-hospital-interior','decision':'Future different reception/waiting image; reserve consultation image for content only'},
        {'placement':'Principal doctor','assetRef':'placeholder-doctor-portrait','decision':'One approved identity portrait may intentionally recur on own directory/profile/leadership; never fictional portrait'},
        {'placement':'Facilities','assetRef':'placeholder-hospital-facilities','decision':'Distinct photo per confirmed facility; no decorative unrelated reuse'},
        {'placement':'Medical specialties','assetRef':None,'decision':'Withhold unconfirmed services; existing distinct health education images are not evidence of facility/equipment availability'},
        {'placement':'Community initiatives','assetRef':'placeholder-community-photograph','decision':'Distinct approved story photo; no identifiable prisoners without permission'},
        {'placement':'Media coverage','storyRefs':list(stories),'decision':'Own neutral card and social treatment per story. Same story may intentionally reuse its image on archive/detail; video posters per video ID'},
        {'placement':'Health library','assetRef':None,'decision':'Retain existing 25 subject-specific images and exact provenance; shared identity within same article is intentional. Avoid reuse as hospital hero'},
    ],
    'reuseAnalysis':{'scope':'67 pre-existing public image/branding files and five supplied originals; excludes redundant vendor package master inventories',
                     'runtimeImageFileCount':len(public_images),'exactDuplicateGroups':exact,
                     'perceptualMethod':'64-bit difference hash, Hamming distance <=4, photographs/illustrations plus evidence only; SVG/branding excluded; same-byte pairs excluded',
                     'perceptualCandidates':candidates,
                     'placementRepeats':[
                         {'file':'reception.webp','placements':['about-hero','article-booking-guide'],'decision':'Replace About hero with unique real premises image; one existing illustration may remain with its own guide after review'},
                         {'file':'consultation.webp','placements':['about-content','article-understanding-follow-ups'],'decision':'Reserve for guide or replace About content; do not imply authentic consultation photo'},
                         {'file':'patient-guide.webp','placements':['patient-information-hero','article-prepare-for-your-visit'],'decision':'Future unique patient-information visual; own-article repeated card/detail usage allowed'},
                     ],'mutationsPerformed':False},
}
for story in media['stories']:
    story['preparedAssetRefs']=[a['id'] for a in prepared if a['storyRef']==story['id']]
media['videoPreparation']=video_preparations

# One local contact sheet + one compact catalogue; no embedded remote images/scripts.
sheet=Image.new('RGB',(1600,1580),'#F2F8FA')
draw=ImageDraw.Draw(sheet)
draw.text((24,18),'RM HOSPITAL | INTERNAL ASSET REVIEW | ALL PUBLICATION APPROVALS PENDING',font=font(23,True),fill=NAVY)
sheet_items=[a for a in prepared if a['variant']=='card']+[a for a in prepared if a['variant']=='source-review-thumbnail']+[a for a in prepared if a['variant']=='replacement-placeholder']+[a for a in prepared if a['variant']=='video-poster'][:1]
for i,a in enumerate(sheet_items):
    x,y=(i%4)*400,72+(i//4)*370
    with Image.open(ROOT/a['path']) as im:
        im.thumbnail((384,292),Image.Resampling.LANCZOS)
        sheet.paste(im,(x+(400-im.width)//2,y+(292-im.height)//2))
    words=wrap(draw,a['id'].replace('media-','').replace('placeholder-',''),font(13),370)
    for j,line in enumerate(words):draw.text((x+14,y+300+j*17),line,font=font(13),fill=SLATE)
sheet_path=PREPARED/'review-contact-sheet.webp'
sheet.save(sheet_path,'WEBP',quality=90,method=6)
manifest['phase2Preparation']['contactSheet']={'path':sheet_path.relative_to(ROOT).as_posix(),'sha256':digest(sheet_path),'bytes':sheet_path.stat().st_size,'width':sheet.width,'height':sheet.height,'sourceAssetIds':[a['id'] for a in sheet_items],'containsSensitiveEvidence':True,'productionApproved':False,'notes':'Local owner review sheet, not a runtime asset; no upload/public server permitted.'}

def esc(value):
    return html.escape(str(value))

rows=[]
for a in prepared:
    rel=Path(a['path']).relative_to(CONTENT.relative_to(ROOT)).as_posix()
    parent=by_id[a['sourceAssetId']]
    source_link=Path(parent['path']).relative_to(CONTENT.relative_to(ROOT)).as_posix() if parent['path'] and parent['path'].startswith('docs/website-content/') else None
    source_label=('<a href="'+esc(source_link)+'">'+esc(parent['originalFilename'])+'</a>') if source_link else esc(parent['id'])
    rows.append('<tr><td><a href="'+esc(rel)+'">'+esc(a['id'])+'</a><br><small>'+esc(a['variant'])+'</small></td><td>'+source_label+'<br><small>'+esc(a['storyRef'] or 'Missing authentic source')+'</small></td><td>'+esc(f"{a['dimensions']['width']} × {a['dimensions']['height']} · {a['bytes']/1024:.1f} KiB")+'<br><small>Source: '+esc(str(a['before']))+'</small></td><td>'+esc(a['intendedPlacement'])+'</td><td>'+esc(a['qualityLimitations'])+'<br><strong>'+esc(a['status'])+' · permission pending · productionApproved=false</strong></td></tr>')
catalogue='''<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>RM Hospital — internal Phase 2 asset review</title><style>
body{font:16px Arial,sans-serif;color:#0A3054;background:#F2F8FA;margin:0;padding:32px;line-height:1.5}main{max-width:1500px;margin:auto}h1{margin-bottom:8px}a{color:#017478}figure{margin:24px 0}img{width:100%;height:auto;border:1px solid #c6d7df}table{border-collapse:collapse;width:100%;background:white}th,td{border:1px solid #c6d7df;padding:12px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#0A3054;color:white}small{color:#33485A}.notice{background:#D9F0F0;padding:16px;border-left:5px solid #028E91}.scroll{overflow-x:auto}@media(max-width:800px){body{padding:12px}table{min-width:1050px}}</style>
<main><h1>RM Hospital — Phase 2 asset catalogue</h1><p>Local owner review · 1 December 2026 · 31 prepared media assets</p>
<p class="notice"><strong>INTERNAL ONLY.</strong> This file includes links to identifiable-person/prison-context evidence. Keep it on the local authorized workstation or an existing authenticated review channel. Do not upload it to a public site or internet-accessible staging server. Every asset remains unapproved for publication. No player, audio, external image or tracking request is present.</p>
<p><a href="phase-2-summary.md">Phase 2 report and placement recommendations</a> · <a href="asset-manifest.json">Canonical asset manifest</a> · <a href="media-inventory.json">Stories and video metadata</a></p>
<figure><a href="prepared-media/review-contact-sheet.webp"><img src="prepared-media/review-contact-sheet.webp" alt="Internal contact sheet of neutral media cards, source-clipping review thumbnails and replacement placeholders; permissions pending"></a><figcaption>Open individual viewer links below for native-resolution text. The contact sheet is an overview, not an enhanced scan. All five source viewers preserve the complete original decoded pixels, attribution and aspect ratio.</figcaption></figure>
<p>Full source viewers use lossless WebP. Larger files than the original JPEG can be expected: decoded text is preserved exactly rather than recompressed. Source review thumbnails contain the full clipping without cropping; neutral cards contain no source pixels or people. Doctor and current hospital photographs remain missing.</p>
<div class="scroll"><table><thead><tr><th>Prepared derivative</th><th>Original and story</th><th>Dimensions / bytes</th><th>Proposed placement</th><th>Quality and permission</th></tr></thead><tbody>'''+''.join(rows)+'''</tbody></table></div></main></html>
'''
(CONTENT/'asset-review-catalogue.html').write_text(catalogue,encoding='utf-8')
write('asset-manifest.json',manifest)
write('media-inventory.json',media)
print(f'Prepared {len(prepared)} media files plus one contact sheet; {len(exact)} pre-existing exact-duplicate groups; {len(candidates)} perceptual candidates. No originals or runtime files changed.')
