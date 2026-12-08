"""AsBot copy for the backend messages that name LangBot.

Upstream catalogs stay untouched; ``t()`` and ``error_text()`` consult this
module first. Scope and reasoning: dev-docs/digital-employee/branding.md (A3).
"""

from __future__ import annotations

NAME = 'AsBot'

# Product copy: "LangBot" names this product, in every language.
_PRODUCT_MESSAGES = frozenset(
    {
        'Show the LangBot version',
        'Slack authorization completed. Return to LangBot to finish setup.',
        'Slack authorization failed or expired. Return to LangBot for details.',
    }
)

# Plugin compatibility speaks of the "platform version": the number stays upstream's.
_REWRITTEN: dict[str, dict[str, str]] = {
    'The declared LangBot version range is incompatible with the current version ({current})': {
        'en_US': 'The declared platform version range is incompatible with the current version ({current})',
        'zh_Hans': '该插件声明的平台版本范围与当前版本（{current}）不兼容',
        'zh_Hant': '此外掛宣告的平台版本範圍與目前版本（{current}）不相容',
        'ja_JP': 'このプラグインが宣言したプラットフォームの対応範囲に現在のバージョン（{current}）は含まれていません',
        'es_ES': 'El rango de versiones de plataforma declarado por el complemento no es compatible con la versión actual ({current})',
        'ru_RU': 'Заявленный плагином диапазон версий платформы несовместим с текущей версией ({current})',
        'th_TH': 'ช่วงเวอร์ชันแพลตฟอร์มที่ปลั๊กอินระบุไม่รองรับเวอร์ชันปัจจุบัน ({current})',
        'vi_VN': 'Phạm vi phiên bản nền tảng mà plugin khai báo không tương thích với phiên bản hiện tại ({current})',
    },
    'No plugin version is compatible with this LangBot version': {
        'en_US': 'No plugin version is compatible with this platform version',
        'zh_Hans': '该插件没有兼容当前平台版本的版本',
        'zh_Hant': '該外掛沒有相容目前平台版本的版本',
        'ja_JP': '現在のプラットフォームバージョンに対応するプラグインのバージョンはありません',
        'es_ES': 'Ninguna versión del complemento es compatible con esta versión de la plataforma',
        'ru_RU': 'Нет версии плагина, совместимой с текущей версией платформы',
        'th_TH': 'ไม่มีเวอร์ชันปลั๊กอินที่เข้ากันได้กับแพลตฟอร์มเวอร์ชันนี้',
        'vi_VN': 'Không có phiên bản plugin tương thích với phiên bản nền tảng hiện tại',
    },
    # AsBot's own message (utils/brand.py SPACE_DISABLED_MESSAGE); the config key stays verbatim.
    'Upstream Space services are disabled on this instance (space.enabled is false)': {
        'en_US': 'Upstream Space services are disabled on this instance (space.enabled is false)',
        'zh_Hans': '此实例已关闭上游 Space 服务（space.enabled 为 false）',
        'zh_Hant': '此實例已關閉上游 Space 服務（space.enabled 為 false）',
        'ja_JP': 'このインスタンスでは上流の Space サービスが無効です（space.enabled が false）',
        'es_ES': 'Los servicios Space de origen están desactivados en esta instancia (space.enabled es false)',
        'ru_RU': 'Сервисы Space исходного проекта отключены в этом экземпляре (space.enabled = false)',
        'th_TH': 'อินสแตนซ์นี้ปิดบริการ Space ต้นทางไว้ (space.enabled เป็น false)',
        'vi_VN': 'Phiên bản này đã tắt các dịch vụ Space gốc (space.enabled là false)',
    },
}


def apply(key: str, language: str, text: str) -> str:
    """Return the AsBot text for a catalog key already resolved to ``text``."""
    rewritten = _REWRITTEN.get(key)
    if rewritten is not None:
        return rewritten[language]
    if key in _PRODUCT_MESSAGES:
        return text.replace('LangBot', NAME)
    return text
