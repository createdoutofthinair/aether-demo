// First draw, title, illustrative valuation in credits, description.
// Repeated identical objects have separate ranges so the viewer isolates one.
const entries=[
[0,'Floor assembly',3100,'A recessed floor with narrow joints that define the perimeter of the residence.'],
[3,'Meridian platform',1900,'A circular stone inlay marks the conversation area and follows the curve of the seating.'],
[8,'Ceiling assembly',3400,'A continuous cove softens the transition between the wall panels and the ceiling.'],
[12,'Corner trim',280,'A curved corner section with fine metal edging that joins two wall panels.',3],
[24,'Window frame',2300,'A deep surround frames the view of Earth and carries the edge of the panoramic glazing.'],
[27,'Panoramic glazing',4850,'Tinted window layers span the observation side of the room.'],
[32,'Wall panels',2600,'Interior wall sections with a contrasting metallic reveal along the joints.'],
[38,'Entry door',1950,'A glazed entrance with a recessed frame and contrasting trim.'],
[49,'Wall module',480,'A wide interior panel positioned between the structural columns.'],
[52,'Air vent',230,'Parallel openings distribute air along the room perimeter.'],
[58,'Column',790,'A vertical support with metal detailing at the edge of the wall panels.'],
[61,49],[64,52],[70,58],[73,49],[76,52],[82,58],[85,49],[88,52],[94,58],
[97,'Climate terminal',420,'Use the touch panel by the door to adjust the intensity of the room lights.'],
[103,'Halo pendant',1680,'A suspended ring lights the conversation area. Its broad diffuser follows the outline of the platform below.'],
[107,'Orbit coffee table',1240,'A low circular table with a ceramic surface. The rounded edge leaves space for the surrounding lounge chairs.'],
[113,'Orbit lounge chair',960,'A curved outer shell wraps around upholstered seating. A narrow welt traces the cushion edge above a recessed base.',7],
[141,'Holographic display',840,'A tabletop optical display with a layered lens assembly. Rotate it to see the housing beneath the lens.'],
[150,'Orbital volume',42,'A bound edition from the residence library. The cover and spine use contrasting finishes.'],
[153,'Media remote',95,'A handheld controller with recessed controls for the entertainment system.'],
[161,'Serving bowl',115,'A shallow vessel with an open profile that keeps the view across the table clear.'],
[164,'Crescent sofa',2650,'The curved seat faces the center of the lounge. A continuous back connects the seating positions, with loose cushions arranged along its inner edge.'],
[171,'Velvet cushion',92,'A soft accent cushion with a raised welt outlining the seam.'],[175,'Silk cushion',110,'A smooth accent cushion that catches the light across its folds.'],[177,171],
[181,'Knot cushion',85,'Interwoven padded loops form a sculptural cushion.'],[182,'Lumbar cushion',78,'An elongated cushion for lower back or neck support.'],
[184,'Orbit ottoman',380,'A compact upholstered footrest that doubles as an extra seat.',4],
[192,'Porcelain side table',460,'A small table for personal items beside the seating. Its narrow base keeps the floor clear.',5],
[202,'Charging pad',140,'A low charging surface with a leather inset for small personal devices.'],
[207,'Media console',1350,'A horizontal storage unit in smoked walnut anchors the television wall.'],
[212,'Ceramic hearth',1480,'A dark ceramic surround draws a line beneath the media display.'],
[219,'Cinema display',3200,'A widescreen television with rounded corners and a smoked glass face. Select the screen in the room to play the video playlist.'],
[227,'Light strip',170,'A slim diffused strip follows the edge of the display wall.'],
[231,'Tower speaker',590,'A vertical speaker enclosure flanks the display at seated listening height.'],
[236,'Display cabinet',1120,'A recessed case with a divided interior for the sculpture collection. The upper and lower lights can be adjusted separately.'],
[241,'Wall sconce',320,'A wall light with a broad diffuser that casts light across adjacent panels.'],
[247,'Cabinet spotlight',105,'A compact downlight for highlighting individual pieces on the display shelves.',4],
[255,227],[259,231],[264,236],[269,241],[275,247],
[283,'Ship miniature',680,'A scale spacecraft on a display stand. Rotate the model to examine the underside and the trailing edges of the wings.'],
[289,'Infinity sculpture',780,'A ribbon twists through a continuous loop. Its silhouette changes from a figure eight to a narrow arc as it turns.'],
[291,'Orrery',1140,'A sculptural arrangement of orbital paths and spheres on a shared base.'],
[300,'Mineral specimen',260,'Faceted surfaces catch the light at different angles. A small display base separates the specimen from its shelf.'],
[304,'Bonsai',520,'A miniature branching tree shaped for display at close range.'],
[311,'Framed print',145,'A small framed image sized for a shelf or console.'],
[316,'Glass sculpture',610,'Translucent layers give the sculpture a different outline from each side.'],
[319,'Observation daybed',1920,'A long upholstered platform beside the panoramic window. Its raised end supports a reclining position with a view of Earth.'],
[324,'Woven throw',155,'A folded textile that drapes over the edge of the daybed. Fine fringe finishes the exposed end.'],[326,182],
[328,'Window bench',890,'A low bench along the observation wall leaves the sightline to the window open.'],
[334,'Olive planter',310,'A deep container for the indoor olive tree.'],[338,'Olive tree',880,'A branching indoor tree with a broad canopy of narrow leaves.'],
[344,'Plant uplight',165,'An upward facing fixture illuminates foliage from below.'],
[350,'Water feature',1660,'A compact indoor fountain with a shallow basin and sculpted surround.'],
[356,'Reading rug',410,'A textile floor covering defines the reading area.'],
[360,'Reading chair',1170,'A supportive chair for the reading corner, paired with a separate footrest.'],
[365,'Reading footrest',310,'A padded support upholstered to match the reading chair.'],
[369,'Reading lamp',430,'A focused light beside the chair for reading without raising the light level across the room.'],
[373,'Filament artwork',1250,'A layered wall composition with fine raised lines that cast narrow shadows.'],
[377,'Indoor garden',920,'A planted arrangement that brings a band of foliage into the interior.'],
[382,'Tropical plant',235,'Broad leaves overlap at different heights to form a dense canopy.'],[387,344],[393,382],[398,344],[404,382],[409,344],
[415,'Moss panel',670,'A vertical planted surface with a low, textured profile.'],[418,241],[424,241],
[430,'Walnut divider',1360,'A partial screen in walnut separates the functional areas of the room.'],
[433,'Hanging planter',180,'A suspended container that leaves room for trailing stems.'],[436,'Pothos',110,'A trailing plant with overlapping leaves that hang below the planter rim.'],
[440,'Library shelves',1850,'Smoked walnut shelving for books, framed pieces and small sculptures.'],
[443,150],[446,'Meridian volume',48,'A companion volume from the Meridian collection.'],[449,150],[452,446],[455,446],[458,150],[461,446],[464,150],[467,446],[470,446],[473,150],
[476,'Floating shelf',360,'A slim wall-mounted ledge with a metallic edge.'],[482,'Ceramic vessel',175,'A small ceramic piece with a continuous curved profile.'],[483,311],[488,300],[492,289],
[494,'Charging dock',190,'A low charging station against the wall for the robot vacuum.'],
[498,'Robot vacuum',720,'An autonomous floor cleaner with a low circular shell. Use its controls in the room to clean, pause or return to the dock.'],
[505,'Climate unit',1280,'A wall-mounted environmental unit framed in smoked walnut.'],[511,241],[517,241],
[523,'Residence bar',2950,'A long counter with a porcelain work surface and seating for three.'],
[528,'Swivel stool',420,'A raised bar seat. In the room you can choose to face the counter or turn toward the lounge.',4],
[540,'Serving tray',98,'A low serving surface in brushed titanium.'],
[541,'Tumbler',55,'A short drinking glass with a substantial base and a narrow rim.',3],
[547,'Decanter',220,'A table vessel with a broad body and a slim neck for pouring.'],
[550,'Bar lamp',345,'A compact table light that illuminates the serving surface.'],
[556,'Vase',190,'A decorative vessel with a metallic accent around its profile.'],
[559,'Flower arrangement',125,'A cut flower arrangement for the bar counter.'],
[563,373]]
export function collection(room,owners){
 const list=[]
 const end=room.draws.findIndex(([m])=>room.materials[m].name==='Orbital background')
 if(end!==567)throw Error('Orbit collection needs updated mesh ranges')
 entries.forEach(([first,key,...rest],i)=>{
   const [,title,price,description,stride]=typeof key==='number'?entries.find(a=>a[0]===key):[first,key,...rest]
   const stop=entries[i+1]?.[0]??end
   for(let start=first;start<stop;start+=stride||stop-first){
     const item={start,end:Math.min(stop,start+(stride||stop-first)),title,price,description,index:list.length}
     list.push(item)
     const plain={label:title,display:first===219}
     for(let j=start;j<item.end;j++){
       const owner=owners[j]??=plain
       owner.item=item
     }
   }
 })
 return list
}
