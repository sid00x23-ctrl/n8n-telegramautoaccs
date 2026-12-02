"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.addAdditionalFields = addAdditionalFields;
exports.addReplyMarkup = addReplyMarkup;
exports.apiRequest = apiRequest;
exports.getImageBySize = getImageBySize;
exports.getPropertyName = getPropertyName;
exports.getSecretToken = getSecretToken;
exports.createSendAndWaitMessageBody = createSendAndWaitMessageBody;
const di_1 = require("@n8n/di");
const n8n_core_1 = require("n8n-core");
const n8n_workflow_1 = require("n8n-workflow");
const utils_1 = require("../../utils/sendAndWait/utils");
const utilities_1 = require("../../utils/utilities");
/**
 * Add the additional fields to the body
 *
 * @param {IDataObject} body The body object to add fields to
 * @param {number} index The index of the item
 */

function decodeHtmlEntities(s) {
    return s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g,' ');
}
const ENTITY_TAG_MAP = {
    b:'bold',strong:'bold',i:'italic',em:'italic',
    u:'underline',ins:'underline',s:'strikethrough',strike:'strikethrough',del:'strikethrough',
    code:'code',pre:'pre',a:'text_link','tg-emoji':'custom_emoji','tg-spoiler':'spoiler',blockquote:'blockquote',
};
function htmlToTelegramEntities(html) {
    let text = '';
    const entities = [];
    const stack = [];
    const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g;
    let last = 0, m;
    const appendText = (raw) => { const decoded = decodeHtmlEntities(raw); if (/^[\s]*$/.test(decoded) && text.length > 0) return; text += decoded; };
    const closeTag = (tagName) => {
        const eType = ENTITY_TAG_MAP[tagName];
        if (!eType) return;
        for (let i = stack.length - 1; i >= 0; i--) {
            if (stack[i].entityType === eType) {
                const item = stack.splice(i, 1)[0];
                const len = text.length - item.offset;
                if (len > 0) {
                    const ent = { type: item.entityType, offset: item.offset, length: len };
                    if (item.url) ent.url = item.url;
                    if (item.language) ent.language = item.language;
                    if (item.custom_emoji_id) ent.custom_emoji_id = item.custom_emoji_id;
                    entities.push(ent);
                }
                break;
            }
        }
    };
    while ((m = tagRe.exec(html)) !== null) {
        appendText(html.slice(last, m.index));
        last = tagRe.lastIndex;
        const isClose = m[1] === '/';
        const tag = m[2].toLowerCase();
        const attrStr = m[3];
        const getAttr = (name) => { const r = new RegExp(name + '=["\'\']([^"\'\']*)["\'\'\']','i').exec(attrStr); return r ? r[1] : ''; };
        if (!isClose) {
            switch(tag) {
                case 'br': case 'hr': text += '\n'; break;
                case 'p': case 'div': if (text.length > 0 && !text.endsWith('\n')) text += '\n'; break;
                case 'h1': case 'h2': case 'h3':
                    if (text.length > 0 && !text.endsWith('\n')) text += '\n';
                    stack.push({entityType:'bold',offset:text.length}); break;
                case 'h4': case 'h5': case 'h6':
                    if (text.length > 0 && !text.endsWith('\n')) text += '\n';
                    stack.push({entityType:'italic',offset:text.length}); break;
                case 'li': if (text.length > 0 && !text.endsWith('\n')) text += '\n'; text += '\u2022 '; break;
                case 'tr': if (text.length > 0 && !text.endsWith('\n')) text += '\n'; break;
                case 'th': stack.push({entityType:'bold',offset:text.length}); break;
                case 'b': case 'strong': stack.push({entityType:'bold',offset:text.length}); break;
                case 'i': case 'em': stack.push({entityType:'italic',offset:text.length}); break;
                case 'u': case 'ins': stack.push({entityType:'underline',offset:text.length}); break;
                case 's': case 'strike': case 'del': stack.push({entityType:'strikethrough',offset:text.length}); break;
                case 'code': stack.push({entityType:'code',offset:text.length}); break;
                case 'pre': { const lang = getAttr('class').replace(/^language-/,''); stack.push({entityType:'pre',offset:text.length,language:lang||undefined}); break; }
                case 'a': stack.push({entityType:'text_link',offset:text.length,url:getAttr('href')}); break;
                case 'tg-emoji': stack.push({entityType:'custom_emoji',offset:text.length,custom_emoji_id:getAttr('emoji-id')}); break;
                case 'tg-spoiler': stack.push({entityType:'spoiler',offset:text.length}); break;
                case 'blockquote': stack.push({entityType:'blockquote',offset:text.length}); break;
            }
        } else {
            switch(tag) {
                case 'p': case 'div': text += text.endsWith('\n') ? '\n' : '\n\n'; break;
                case 'h1': case 'h2': case 'h3': closeTag('b'); text += '\n'; break;
                case 'h4': case 'h5': case 'h6': closeTag('i'); text += '\n'; break;
                case 'th': closeTag('b'); text += ' | '; break;
                case 'td': text += ' | '; break;
                case 'tr': if (text.endsWith(' | ')) text = text.slice(0,-3); text += '\n'; break;
                case 'li': if (!text.endsWith('\n')) text += '\n'; break;
                default: closeTag(tag);
            }
        }
    }
    appendText(html.slice(last));
    // Collapse 3+ newlines but DON'T trim — that would shift entity offsets
    // Instead: strip leading newlines and adjust offsets, strip trailing newlines only
    const leadingNewlines = text.match(/^\n*/)[0].length;
    if (leadingNewlines > 0) {
        text = text.slice(leadingNewlines);
        for (const e of entities) { e.offset = Math.max(0, e.offset - leadingNewlines); }
    }
    // Collapse 3+ newlines, adjusting entity offsets for each collapse
    const newlineRunRe = /\n{3,}/g;
    const nlRuns = [];
    let nlM;
    while ((nlM = newlineRunRe.exec(text)) !== null) {
        nlRuns.push({ start: nlM.index, removed: nlM[0].length - 2 });
    }
    // Process right-to-left so earlier indices stay valid
    for (let ri = nlRuns.length - 1; ri >= 0; ri--) {
        const { start, removed } = nlRuns[ri];
        const end = start + removed + 2;
        text = text.slice(0, start + 2) + text.slice(end);
        for (const e of entities) {
            if (e.offset >= end) {
                e.offset -= removed;
            } else if (e.offset > start + 2) {
                e.offset = start + 2;
            }
        }
    }
    text = text.replace(/\n+$/, '');
    // Remove entities that now start at or beyond text length
    const filtered = entities.filter(e => e.offset < text.length);
    for (const e of filtered) { e.length = Math.min(e.length, text.length - e.offset); }
    return { text, entities: filtered };
}
function addAdditionalFields(body, index, nodeVersion, instanceId) {
    const operation = this.getNodeParameter('operation', index);
    // Add the additional fields
    const additionalFields = this.getNodeParameter('additionalFields', index);
    if (operation === 'sendMessage') {
        const attributionText = 'This message was sent automatically with ';
        const link = (0, utilities_1.createUtmCampaignLink)('n8n-nodes-base.telegram', instanceId);
        if (nodeVersion && nodeVersion >= 1.1 && additionalFields.appendAttribution === undefined) {
            additionalFields.appendAttribution = false;
        }
        if (!additionalFields.parse_mode) {
            additionalFields.parse_mode = 'Markdown';
        }
        const regex = /(https?|ftp|file):\/\/\S+|www\.\S+|\S+\.\S+/;
        const containsUrl = regex.test(body.text);
        if (!containsUrl) {
            body.disable_web_page_preview = true;
        }
        if (additionalFields.appendAttribution) {
            if (additionalFields.parse_mode === 'Markdown') {
                body.text = `${body.text}\n\n_${attributionText}_[n8n](${link})`;
            }
            else if (additionalFields.parse_mode === 'HTML') {
                body.text = `${body.text}\n\n<em>${attributionText}</em><a href="${link}" target="_blank">n8n</a>`;
            }
        }
        if (nodeVersion &&
            nodeVersion >= 1.2 &&
            additionalFields.disable_web_page_preview === undefined) {
            body.disable_web_page_preview = true;
        }
        delete additionalFields.appendAttribution;
    }
    Object.assign(body, additionalFields);
    // Rich HTML: convert to entities
    if (body.parse_mode === 'RichHTML') {
        const srcField = body.text || body.caption || '';
        const { text: convertedText, entities } = htmlToTelegramEntities(srcField);
        if (body.text !== undefined) {
            body.text = convertedText;
            if (entities.length > 0) body.entities = entities;
        } else if (body.caption !== undefined) {
            body.caption = convertedText;
            if (entities.length > 0) body.caption_entities = entities;
        }
        delete body.parse_mode;
    }
    // Add the reply markup
    addReplyMarkup.call(this, body, index);
}
/**
 * Build the `reply_markup` field from the node's reply markup parameters
 *
 * @param {IDataObject} body The body object to add the reply markup to
 * @param {number} index The index of the item
 */
function addReplyMarkup(body, index) {
    const operation = this.getNodeParameter('operation', index);
    let replyMarkupOption = '';
    if (operation !== 'sendMediaGroup') {
        replyMarkupOption = this.getNodeParameter('replyMarkup', index);
        if (replyMarkupOption === 'none') {
            return;
        }
    }
    body.reply_markup = {};
    if (['inlineKeyboard', 'replyKeyboard'].includes(replyMarkupOption)) {
        let setParameterName = 'inline_keyboard';
        if (replyMarkupOption === 'replyKeyboard') {
            setParameterName = 'keyboard';
        }
        const keyboardData = this.getNodeParameter(replyMarkupOption, index);
        // @ts-ignore
        body.reply_markup[setParameterName] =
            [];
        let sendButtonData;
        if (keyboardData.rows !== undefined) {
            for (const row of keyboardData.rows) {
                const sendRows = [];
                if (row.row?.buttons === undefined) {
                    continue;
                }
                for (const button of row.row.buttons) {
                    sendButtonData = {};
                    // Parse <tg-emoji emoji-id="...">...</tg-emoji> from button text
                    let buttonText = button.text || '';
                    const tgEmojiMatch = buttonText.match(/<tg-emoji\s+emoji-id=["'](\d+)["'][^>]*>([^<]*)<\/tg-emoji>/);
                    if (tgEmojiMatch) {
                        sendButtonData.icon_custom_emoji_id = tgEmojiMatch[1];
                        buttonText = buttonText.replace(/<tg-emoji\s+emoji-id=["']\d+["'][^>]*>[^<]*<\/tg-emoji>/g, '').trim();
                    }
                    sendButtonData.text = buttonText || button.text;
                    if (button.additionalFields) {
                        const fields = Object.assign({}, button.additionalFields);
                        if (!fields.style) delete fields.style;
                        if (!fields.icon_custom_emoji_id) delete fields.icon_custom_emoji_id;
                        if (fields.icon_custom_emoji_id) sendButtonData.icon_custom_emoji_id = fields.icon_custom_emoji_id;
                        delete fields.icon_custom_emoji_id;
                        Object.assign(sendButtonData, fields);
                    }
                    sendRows.push(sendButtonData);
                }
                // @ts-ignore
                const array = body.reply_markup[setParameterName];
                array.push(sendRows);
            }
        }
    }
    else if (replyMarkupOption === 'forceReply') {
        const forceReply = this.getNodeParameter('forceReply', index);
        body.reply_markup = forceReply;
    }
    else if (replyMarkupOption === 'replyKeyboardRemove') {
        const forceReply = this.getNodeParameter('replyKeyboardRemove', index);
        body.reply_markup = forceReply;
    }
    if (replyMarkupOption === 'replyKeyboard') {
        const replyKeyboardOptions = this.getNodeParameter('replyKeyboardOptions', index);
        Object.assign(body.reply_markup, replyKeyboardOptions);
    }
}
/**
 * Make an API request to Telegram
 *
 */
async function apiRequest(method, endpoint, body, query, option = {}) {
    const credentials = await this.getCredentials('telegramApi');
    query = query || {};
    const options = {
        headers: {},
        method,
        uri: `${credentials.baseUrl}/bot${credentials.accessToken}/${endpoint}`,
        body,
        qs: query,
        json: true,
    };
    if (Object.keys(option).length > 0) {
        Object.assign(options, option);
    }
    if (Object.keys(body).length === 0) {
        delete options.body;
    }
    if (Object.keys(query).length === 0) {
        delete options.qs;
    }
    try {
        return await this.helpers.request(options);
    }
    catch (error) {
        throw new n8n_workflow_1.NodeApiError(this.getNode(), error);
    }
}
function getImageBySize(photos, size) {
    const sizes = {
        small: 0,
        medium: 1,
        large: 2,
        extraLarge: 3,
    };
    const index = sizes[size];
    return photos[index];
}
function getPropertyName(operation) {
    return operation.replace('send', '').toLowerCase();
}
function getSecretToken() {
    // Only characters A-Z, a-z, 0-9, _ and - are allowed.
    const secret_token = `${this.getWorkflow().id}_${this.getNode().id}`;
    return secret_token.replace(/[^a-zA-Z0-9\_\-]+/g, '');
}
function createSendAndWaitMessageBody(context, chatApproval = false) {
    const chat_id = context.getNodeParameter('chatId', 0);
    const config = (0, utils_1.getSendAndWaitConfig)(context);
    let text = config.message;
    if (config.appendAttribution !== false) {
        const instanceId = context.getInstanceId();
        const attributionText = 'This message was sent automatically with ';
        const link = (0, utilities_1.createUtmCampaignLink)('n8n-nodes-base.telegram', instanceId);
        text = `${text}\n\n_${attributionText}_[n8n](${link})`;
    }
    const body = {
        chat_id,
        text,
        disable_web_page_preview: true,
        parse_mode: 'Markdown',
        reply_markup: {
            inline_keyboard: [
                config.options.map((option) => {
                    if (chatApproval) {
                        const executionId = context.getExecutionId();
                        const hmacSecret = di_1.Container.get(n8n_core_1.InstanceSettings).hmacSignatureSecret;
                        return {
                            text: option.label,
                            callback_data: (0, n8n_core_1.buildHitlCallbackReference)(executionId, option.approved ? 'a' : 'd', hmacSecret),
                        };
                    }
                    return {
                        text: option.label,
                        url: option.url,
                    };
                }),
            ],
        },
    };
    return body;
}
//# sourceMappingURL=GenericFunctions.js.map