import {Component,computed,effect,HostListener,inject,signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {Store} from '../services/store';
import {confirmationForContext} from '../services/confirmation';
import {TodayService} from '../services/today';
import {WellnessLog} from '../models/domain';
import {validWellness,sleepLabel,muscleWork} from '../services/wellness';
import {FormDraftService,DraftSession} from '../services/form-drafts';
import {DateFieldComponent} from '../shared/date-field.component';
import {IconComponent} from '../shared/icon.component';
import {StatusComponent} from '../shared/status.component';
type RecoveryDraft=WellnessLog;
type Rating='sleepQuality'|'energy'|'stress';
@Component({standalone:true,imports:[FormsModule,RouterLink,DateFieldComponent,IconComponent,StatusComponent],templateUrl:'./recovery.component.html',styleUrls:['./wellness-design.css','./recovery-redesign.css']})
export class RecoveryComponent {
 private confirmation=confirmationForContext();
 s=inject(Store);clock=inject(TodayService);drafts=inject(FormDraftService);
 editorOpen=signal(false);
 editorDateLabel(){return this.date===this.clock.date()?'oggi':this.date.split('-').reverse().join('/');}
 editorActionLabel(){return this.editorOpen()?'Chiudi check-in'+(this.date===this.clock.date()?'':' del '+this.editorDateLabel()):this.date!==this.clock.date()?'Apri check-in del '+this.editorDateLabel():'Registra come ti senti';}
 /** Valutazioni 1-5 a un tocco; toccare di nuovo il valore scelto lo toglie. */
 readonly ratingFields:{key:Rating;label:string;words:string[]}[]=[{key:'sleepQuality',label:'Qualità del sonno',words:['Molto bassa','Bassa','Discreta','Buona','Ottima']},{key:'energy',label:'Energia',words:['Molto bassa','Bassa','Media','Buona','Molto alta']},{key:'stress',label:'Stress',words:['Molto basso','Basso','Medio','Alto','Molto alto']}];
 value(key:Rating){return this[key];}
 rate(key:Rating,value:number){this[key]=this[key]===value?null:value;this.changed();}
 editDate(date:string){this.loadDate(date);this.editorOpen.set(true);}
 date=this.clock.date();sleepMinutes:number|null=null;sleepQuality:number|null=null;energy:number|null=null;stress:number|null=null;soreness:Record<string,number>={};notes='';
 baseline='';loaded=false;saving=signal(false);restored=signal(false);
 session?:DraftSession<RecoveryDraft>;
 logs=computed(()=>[...this.s.data().wellnessLogs].sort((a,b)=>b.date.localeCompare(a.date)));
 current=computed(()=>this.logs().find(row=>row.date===this.clock.date()));
 focus=computed(()=>muscleWork(this.s.data(),this.daysAgo(6),this.clock.date()).filter(g=>g.sets).slice(0,4));
 maxFocus=computed(()=>Math.max(1,...this.focus().map(group=>group.sets)));
 sleepLabel=sleepLabel;
 constructor(){effect(()=>{if(this.s.ready()&&!this.loaded){this.loaded=true;this.loadDate(this.clock.date());this.session=this.drafts.bind(this.s.archiveKey(),'wellness',()=>{const row=this.capture();return JSON.stringify(row)===this.baseline?null:row;},row=>{if(row&&typeof row.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(row.date)&&typeof row.notes==='string'&&row.soreness&&typeof row.soreness==='object'){this.fill(row);this.restored.set(true);this.editorOpen.set(true);}});}});}
 daysAgo(days:number){const date=new Date(this.clock.date()+'T12:00:00');date.setDate(date.getDate()-days);return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');}
 private fill(row:WellnessLog){this.date=row.date;this.sleepMinutes=row.sleepMinutes??null;this.sleepQuality=row.sleepQuality??null;this.energy=row.energy??null;this.stress=row.stress??null;this.soreness={...row.soreness};this.notes=row.notes;}
 async changeDate(next:string){
  const previous=this.date;
  if(next!==previous&&JSON.stringify(this.capture())!==this.baseline&&!await this.confirmation.ask('Hai modifiche non salvate. Cambiando data andranno perse: continuare?')){this.date=next;await Promise.resolve();this.date=previous;return;}
  this.loadDate(next);
 }
 loadDate(date:string){this.fill(this.logs().find(row=>row.date===date)||{id:'wellness-'+date,date,soreness:{},notes:''});this.baseline=JSON.stringify(this.capture());this.restored.set(false);this.session?.changed();}
 capture():RecoveryDraft{return {id:'wellness-'+this.date,date:this.date,...(this.sleepMinutes===null?{}:{sleepMinutes:this.sleepMinutes}),...(this.sleepQuality===null?{}:{sleepQuality:this.sleepQuality}),...(this.energy===null?{}:{energy:this.energy}),...(this.stress===null?{}:{stress:this.stress}),soreness:{...this.soreness},notes:this.notes};}
 @HostListener('input') @HostListener('change') changed(){this.session?.changed();}
 setSoreness(id:string,value:number){this.soreness[id]=value;this.changed();}
 deleteSoreness(id:string){delete this.soreness[id];this.changed();}
 async save(){if(this.saving())return;const row=this.capture();if(!validWellness(row)||row.date>this.clock.date()){this.s.error.set('Controlla la data e i valori del diario.');return;}if(row.sleepMinutes==null&&row.sleepQuality==null&&row.energy==null&&row.stress==null&&!row.notes.trim()&&!Object.keys(row.soreness).length){this.s.error.set('Compila almeno un dato prima di salvare il check-in.');return;}this.saving.set(true);try{if(await this.s.saveWellness(row)){this.baseline=JSON.stringify(row);if(JSON.stringify(this.capture())===this.baseline)await this.session?.clear();else await this.session?.flush();this.restored.set(false);}}finally{this.saving.set(false);}}
 async remove(row:WellnessLog){if(!await this.confirmation.ask({message:'Eliminare il check-in del '+row.date.split('-').reverse().join('/')+'? Gli altri giorni restano nel diario.',tone:'danger'}))return;if(await this.s.removeWellness(row.id)&&this.date===row.date)this.loadDate(row.date);}
 ngOnDestroy(){void this.session?.destroy();}
}
