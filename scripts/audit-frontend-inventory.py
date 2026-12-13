"""Produce a source coverage index, not a claim that every interaction was executed."""
from pathlib import Path
import json
import re

root = Path(__file__).resolve().parents[1]
target = root / 'docs' / 'audits'
target.mkdir(parents=True, exist_ok=True)
tags = re.compile(r'<(button|Button|IconButton|Link|NavLink|a|form|select|Select|Dropdown|Dialog|Drawer|Tabs|Accordion|input|Input|Textarea|Checkbox|Switch|RadioGroup)\b')
interactions = []
for path in sorted((root / 'frontend' / 'src').rglob('*.tsx')):
    if '.test.' in path.name:
        continue
    source = path.read_text(encoding='utf-8-sig')
    development = path.stem in {'HomeDemo', 'DiscoveryDemo', 'MovieDetailDemo', 'NotificationPreview', 'Showcase'}
    for match in tags.finditer(source):
        interactions.append({'file': path.relative_to(root).as_posix(), 'line': source.count('\n', 0, match.start()) + 1, 'element': match[1], 'developmentOnly': development})
spec = json.loads((root / 'backend/src/main/resources/static/api/v1/openapi.json').read_text(encoding='utf-8-sig'))
operations = [{'method': method.upper(), 'path': path, 'operationId': operation.get('operationId'), 'security': operation.get('security', spec.get('security', []))} for path, item in spec['paths'].items() for method, operation in item.items() if method in {'get', 'post', 'put', 'patch', 'delete', 'options', 'head'}]
result = {'contractVersion': spec['info']['version'], 'note': 'Source call-site index only. Shared primitives and dynamic rows multiply runtime controls. Development-only entries are not production endpoints; see consolidated report for manual review and runtime evidence.', 'interactionCallSites': interactions, 'apiOperations': operations}
(target / '2026-12-13-integration-inventory.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'interactionCallSites': len(interactions), 'productionCallSites': sum(not item['developmentOnly'] for item in interactions), 'apiOperations': len(operations), 'contractVersion': spec['info']['version']}))
