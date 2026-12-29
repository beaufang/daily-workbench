import { Component, MarkdownRenderer, type App } from 'obsidian';
import { demoteEmbeds } from './record-render';

export async function renderMarkdown(app:App,markdown:string,host:HTMLElement,sourcePath:string,component:Component):Promise<void> {
 host.addClass('wb-md');
 await MarkdownRenderer.render(app,demoteEmbeds(markdown),host,sourcePath,component);
}
